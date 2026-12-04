import { Router } from 'express';
import { pool } from './db';
import { requireAuth, requirePermission, requirePrincipal, can } from './auth';
import { h, HttpError, text, required, isoDate, assertCan, log } from './http';

const router = Router();
router.use(requireAuth);

const select = `
  SELECT s.id, s.admission_no, s.roll_no, s.first_name, s.last_name, s.class_id,
         s.date_of_birth, s.gender, s.address, s.guardian_name, s.guardian_phone,
         s.deleted_at, c.name AS class_name, c.section, c.academic_year
  FROM students s LEFT JOIN school_classes c ON c.id = s.class_id`;

async function input(body: any) {
  const classId = required(body.class_id, 'Class');
  const found = await pool.query(
    'SELECT 1 FROM school_classes WHERE id=$1 AND deleted_at IS NULL', [classId]);
  if (!found.rowCount) throw new HttpError(400, 'The selected class is not available');
  return [
    required(body.admission_no, 'Admission number', 50),
    text(body.roll_no),
    required(body.first_name, 'First name', 100),
    text(body.last_name),
    classId,
    isoDate(body.date_of_birth, 'Date of birth'),
    text(body.gender),
    text(body.address),
    text(body.guardian_name),
    text(body.guardian_phone)
  ];
}

const duplicate = (error: any): never => {
  if (error?.code === '23505') {
    throw new HttpError(409, String(error.constraint).includes('roll')
      ? 'That roll number is already used in this class.'
      : 'That admission number is already used (check the Recycle Bin too).');
  }
  throw error;
};

async function existing(id: string, deleted = false) {
  const found = await pool.query(
    `${select} WHERE s.id=$1 AND s.deleted_at IS ${deleted ? 'NOT NULL' : 'NULL'}`, [id]);
  if (!found.rowCount) throw new HttpError(404, 'Student not found');
  return found.rows[0];
}

// Search by name, roll number, admission number or guardian phone.
router.get('/', requirePermission('students.view'), h(async (req, res) => {
  const q = String(req.query.q ?? '').trim().replace(/[\\%_]/g, '\\$&');
  const classId = text(req.query.class_id);
  const result = await pool.query(
    `${select}
     WHERE s.deleted_at IS NULL
       AND ($1 = '' OR concat_ws(' ', s.first_name, s.last_name) ILIKE '%' || $1 || '%'
            OR s.roll_no ILIKE $1 || '%' OR s.admission_no ILIKE '%' || $1 || '%'
            OR s.guardian_phone ILIKE '%' || $1 || '%')
       AND ($2::uuid IS NULL OR s.class_id = $2::uuid)
     ORDER BY c.name, c.section, length(s.roll_no), s.roll_no, s.first_name
     LIMIT 1000`,
    [q, classId]);
  res.json(result.rows);
}));

router.get('/recycle-bin', requirePermission('students.restore'), h(async (req, res) => {
  const result = await pool.query(`${select} WHERE s.deleted_at IS NOT NULL ORDER BY s.deleted_at DESC`);
  res.json(result.rows.filter((s: any) => can(req.access!, 'students.restore', { classId: s.class_id })));
}));

router.get('/:id', requirePermission('students.view'), h(async (req, res) => {
  res.json(await existing(String(req.params.id)));
}));

router.post('/', requirePermission('students.create'), h(async (req, res) => {
  const values = await input(req.body ?? {});
  assertCan(req, 'students.create', { classId: values[4] });
  const result = await pool.query(
    `INSERT INTO students(admission_no,roll_no,first_name,last_name,class_id,date_of_birth,
       gender,address,guardian_name,guardian_phone)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`, values).catch(duplicate);
  await log(req, 'create', 'student', result.rows[0].id);
  res.status(201).json(result.rows[0]);
}));

// Adds many students to one class. Either every row is saved or none is.
router.post('/import', requirePermission('students.create'), h(async (req, res) => {
  const classId = required(req.body?.class_id, 'Class');
  assertCan(req, 'students.create', { classId });
  const rows: any[] = Array.isArray(req.body?.rows) ? req.body.rows : [];
  if (!rows.length) throw new HttpError(400, 'The file has no students');
  if (rows.length > 500) throw new HttpError(400, 'Import at most 500 students at a time');

  const prepared: unknown[][] = [];
  for (let i = 0; i < rows.length; i++) {
    try {
      prepared.push(await input({ ...rows[i], class_id: classId }));
    } catch (error) {
      if (error instanceof HttpError) throw new HttpError(error.status, `Row ${i + 2}: ${error.message}`);
      throw error;
    }
  }

  const client = await pool.connect();
  let row = 0;
  try {
    await client.query('BEGIN');
    for (; row < prepared.length; row++) {
      await client.query(
        `INSERT INTO students(admission_no,roll_no,first_name,last_name,class_id,date_of_birth,
           gender,address,guardian_name,guardian_phone)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`, prepared[row]);
    }
    await log(req, 'import', 'student', classId, { count: prepared.length }, client);
    await client.query('COMMIT');
  } catch (error: any) {
    await client.query('ROLLBACK');
    if (error?.code === '23505') {
      const what = String(error.constraint).includes('roll') ? 'roll number' : 'admission number';
      throw new HttpError(409, `Row ${row + 2}: that ${what} is already used. Nothing was imported.`);
    }
    throw error;
  } finally {
    client.release();
  }
  res.status(201).json({ imported: prepared.length });
}));

// Moves chosen students to another class. Their earlier marks stay with the old class.
router.post('/promote', requirePrincipal, h(async (req, res) => {
  const from = required(req.body?.from_class_id, 'Current class');
  const to = required(req.body?.to_class_id, 'New class');
  const ids: string[] = Array.isArray(req.body?.student_ids) ? req.body.student_ids : [];
  if (from === to) throw new HttpError(400, 'Choose a different new class');
  if (!ids.length) throw new HttpError(400, 'Select at least one student');
  const target = await pool.query('SELECT 1 FROM school_classes WHERE id=$1 AND deleted_at IS NULL', [to]);
  if (!target.rowCount) throw new HttpError(400, 'The new class is not available');

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    for (const id of ids) {
      const moved = await client.query(
        `UPDATE students SET class_id=$1, updated_at=NOW()
         WHERE id=$2 AND class_id=$3 AND deleted_at IS NULL`, [to, id, from]);
      if (!moved.rowCount) throw new HttpError(409, 'The class list has changed. Reload and try again.');
    }
    await log(req, 'promote', 'student', to, { from, count: ids.length }, client);
    await client.query('COMMIT');
  } catch (error: any) {
    await client.query('ROLLBACK');
    if (error?.code === '23505') {
      throw new HttpError(409, 'A roll number is already used in the new class. Nobody was moved.');
    }
    throw error;
  } finally {
    client.release();
  }
  res.json({ moved: ids.length });
}));

router.put('/:id', requirePermission('students.update'), h(async (req, res) => {
  const current = await existing(String(req.params.id));
  assertCan(req, 'students.update', { classId: current.class_id });
  const values = await input(req.body ?? {});
  // Moving a student to another class needs rights on that class as well.
  assertCan(req, 'students.update', { classId: values[4] });
  await pool.query(
    `UPDATE students SET admission_no=$1,roll_no=$2,first_name=$3,last_name=$4,class_id=$5,
       date_of_birth=$6,gender=$7,address=$8,guardian_name=$9,guardian_phone=$10,updated_at=NOW()
     WHERE id=$11`, [...values, current.id]).catch(duplicate);
  await log(req, 'update', 'student', current.id);
  res.json({ id: current.id });
}));

router.delete('/:id', requirePermission('students.delete'), h(async (req, res) => {
  const current = await existing(String(req.params.id));
  assertCan(req, 'students.delete', { classId: current.class_id });
  await pool.query('UPDATE students SET deleted_at=NOW(), deleted_by=$1 WHERE id=$2',
    [req.user!.id, current.id]);
  await log(req, 'delete', 'student', current.id);
  res.status(204).send();
}));

router.post('/:id/restore', requirePermission('students.restore'), h(async (req, res) => {
  const current = await existing(String(req.params.id), true);
  assertCan(req, 'students.restore', { classId: current.class_id });
  const cls = await pool.query(
    'SELECT 1 FROM school_classes WHERE id=$1 AND deleted_at IS NULL', [current.class_id]);
  if (current.class_id && !cls.rowCount) {
    throw new HttpError(409, 'Restore the student\'s class first.');
  }
  await pool.query(
    'UPDATE students SET deleted_at=NULL, deleted_by=NULL, updated_at=NOW() WHERE id=$1',
    [current.id]).catch(duplicate);
  await log(req, 'restore', 'student', current.id);
  res.json({ id: current.id });
}));

export default router;
