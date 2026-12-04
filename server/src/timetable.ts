import { Router } from 'express';
import { pool } from './db';
import { requireAuth, requirePermission } from './auth';
import { requireModule } from './settings';
import { h, HttpError, text, required, assertCan, log } from './http';

const router = Router();
router.use(requireAuth, requireModule('timetable'));

const list = (deleted: boolean) => h(async (_req, res) => {
  const result = await pool.query(`
    SELECT t.*, c.name AS class_name, c.section, s.name AS subject_name, tr.name AS teacher_name
    FROM timetable_entries t
    JOIN school_classes c ON c.id=t.class_id
    JOIN subjects s ON s.id=t.subject_id
    LEFT JOIN teachers tr ON tr.id=t.teacher_id
    WHERE t.deleted_at IS ${deleted ? 'NOT NULL' : 'NULL'}
    ORDER BY t.day_of_week, t.starts_at, c.name`);
  res.json(result.rows);
});

router.get('/', requirePermission('timetable.view'), list(false));
router.get('/recycle-bin', requirePermission('timetable.restore'), list(true));

type Slot = {
  class_id: string; subject_id: string; teacher_id: string | null;
  day_of_week: number; starts_at: string; ends_at: string; room: string | null;
};

function input(body: any): Slot {
  const slot = {
    class_id: required(body.class_id, 'Class'),
    subject_id: required(body.subject_id, 'Subject'),
    teacher_id: text(body.teacher_id),
    day_of_week: Number(body.day_of_week),
    starts_at: required(body.starts_at, 'Start time'),
    ends_at: required(body.ends_at, 'End time'),
    room: text(body.room)
  };
  if (!(slot.day_of_week >= 1 && slot.day_of_week <= 7)) throw new HttpError(400, 'Choose a day');
  if (slot.starts_at >= slot.ends_at) throw new HttpError(400, 'End time must be later than start time');
  return slot;
}

// A class, teacher or room cannot be in two places at once.
async function assertFree(s: Slot, id: string | null) {
  const clash = await pool.query(
    `SELECT class_id, teacher_id, room FROM timetable_entries
     WHERE deleted_at IS NULL AND day_of_week=$1 AND starts_at < $3::time AND ends_at > $2::time
       AND ($4::uuid IS NULL OR id<>$4::uuid)
       AND (class_id=$5 OR teacher_id=$6 OR lower(room)=lower($7)) LIMIT 1`,
    [s.day_of_week, s.starts_at, s.ends_at, id, s.class_id, s.teacher_id, s.room]);
  if (!clash.rowCount) return;
  const c = clash.rows[0];
  const who = c.class_id === s.class_id ? 'class' : s.teacher_id && c.teacher_id === s.teacher_id ? 'teacher' : 'room';
  throw new HttpError(409, `Timetable clash: that ${who} is already booked at this time.`);
}

const values = (s: Slot) =>
  [s.class_id, s.subject_id, s.teacher_id, s.day_of_week, s.starts_at, s.ends_at, s.room];

async function find(id: string, deleted: boolean) {
  const found = await pool.query(
    `SELECT * FROM timetable_entries WHERE id=$1 AND deleted_at IS ${deleted ? 'NOT NULL' : 'NULL'}`, [id]);
  if (!found.rowCount) throw new HttpError(404, 'Timetable entry not found');
  return found.rows[0];
}

router.post('/', requirePermission('timetable.create'), h(async (req, res) => {
  const slot = input(req.body ?? {});
  assertCan(req, 'timetable.create', { classId: slot.class_id, subjectId: slot.subject_id });
  await assertFree(slot, null);
  const result = await pool.query(
    `INSERT INTO timetable_entries(class_id,subject_id,teacher_id,day_of_week,starts_at,ends_at,room)
     VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id`, values(slot));
  await log(req, 'create', 'timetable', result.rows[0].id);
  res.status(201).json(result.rows[0]);
}));

router.put('/:id', requirePermission('timetable.update'), h(async (req, res) => {
  const current = await find(String(req.params.id), false);
  const slot = input(req.body ?? {});
  assertCan(req, 'timetable.update', { classId: current.class_id, subjectId: current.subject_id });
  assertCan(req, 'timetable.update', { classId: slot.class_id, subjectId: slot.subject_id });
  await assertFree(slot, current.id);
  await pool.query(
    `UPDATE timetable_entries SET class_id=$1,subject_id=$2,teacher_id=$3,day_of_week=$4,
       starts_at=$5,ends_at=$6,room=$7,updated_at=NOW() WHERE id=$8`, [...values(slot), current.id]);
  await log(req, 'update', 'timetable', current.id);
  res.json({ id: current.id });
}));

router.delete('/:id', requirePermission('timetable.delete'), h(async (req, res) => {
  const current = await find(String(req.params.id), false);
  assertCan(req, 'timetable.delete', { classId: current.class_id, subjectId: current.subject_id });
  await pool.query('UPDATE timetable_entries SET deleted_at=NOW(), deleted_by=$1 WHERE id=$2',
    [req.user!.id, current.id]);
  await log(req, 'delete', 'timetable', current.id);
  res.status(204).send();
}));

router.post('/:id/restore', requirePermission('timetable.restore'), h(async (req, res) => {
  const current = await find(String(req.params.id), true);
  assertCan(req, 'timetable.restore', { classId: current.class_id, subjectId: current.subject_id });
  const parents = await pool.query(
    `SELECT 1 FROM school_classes c, subjects s
     WHERE c.id=$1 AND s.id=$2 AND c.deleted_at IS NULL AND s.deleted_at IS NULL`,
    [current.class_id, current.subject_id]);
  if (!parents.rowCount) throw new HttpError(409, 'Restore the class and subject first.');
  await assertFree(current, current.id);
  await pool.query('UPDATE timetable_entries SET deleted_at=NULL, deleted_by=NULL WHERE id=$1', [current.id]);
  await log(req, 'restore', 'timetable', current.id);
  res.json({ id: current.id });
}));

export default router;
