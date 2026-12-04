import { Router } from 'express';
import { pool } from './db';
import { requireAuth, requirePermission } from './auth';
import { requireModule } from './settings';
import { h, HttpError, required, isoDate, assertCan, log } from './http';

const router = Router();
router.use(requireAuth, requireModule('attendance'));
const statuses = ['Present', 'Absent', 'Late', 'Leave'];

router.get('/', requirePermission('attendance.view'), h(async (req, res) => {
  const classId = required(req.query.class_id, 'Class');
  const day = isoDate(required(req.query.day, 'Date'), 'Date');
  const result = await pool.query(
    `SELECT s.id AS student_id, s.roll_no, s.first_name, s.last_name, a.status
     FROM students s
     LEFT JOIN attendance a ON a.student_id=s.id AND a.day=$2 AND a.class_id=$1
     WHERE s.class_id=$1 AND s.deleted_at IS NULL
     ORDER BY length(s.roll_no), s.roll_no, s.first_name`, [classId, day]);
  res.json(result.rows);
}));

router.get('/student/:id', requirePermission('attendance.view'), h(async (req, res) => {
  const result = await pool.query(
    'SELECT status, COUNT(*)::int AS days FROM attendance WHERE student_id=$1 GROUP BY status',
    [String(req.params.id)]);
  res.json(result.rows);
}));

router.put('/', requirePermission('attendance.mark'), h(async (req, res) => {
  const body = req.body ?? {};
  const classId = required(body.class_id, 'Class');
  const day = isoDate(required(body.day, 'Date'), 'Date');
  assertCan(req, 'attendance.mark', { classId });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    for (const entry of Array.isArray(body.entries) ? body.entries : []) {
      if (!entry.status) continue;
      if (!statuses.includes(entry.status)) throw new HttpError(400, 'Unknown attendance status');
      const result = await client.query(
        `INSERT INTO attendance(student_id,class_id,day,status,marked_by)
         SELECT id,$2,$3,$4,$5 FROM students WHERE id=$1 AND class_id=$2 AND deleted_at IS NULL
         ON CONFLICT(student_id,day) DO UPDATE
         SET class_id=EXCLUDED.class_id, status=EXCLUDED.status, marked_by=EXCLUDED.marked_by, updated_at=NOW()`,
        [entry.student_id, classId, day, entry.status, req.user!.id]);
      if (!result.rowCount) throw new HttpError(400, 'A student in this list is no longer in the class');
    }
    await log(req, 'mark', 'attendance', classId, { day }, client);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
  res.json({ ok: true });
}));

export default router;
