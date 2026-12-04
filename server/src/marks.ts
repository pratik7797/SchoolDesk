import { Router } from 'express';
import { pool } from './db';
import { requireAuth, requirePermission, can } from './auth';
import { requireModule, getSettings } from './settings';
import { h, HttpError, required, assertCan, log } from './http';

const router = Router();
router.use(requireAuth, requireModule('marks'));

// Mark sheet for one class, subject and exam.
router.get('/sheet', requirePermission('marks.view'), h(async (req, res) => {
  const classId = required(req.query.class_id, 'Class');
  const subjectId = required(req.query.subject_id, 'Subject');
  const examId = required(req.query.exam_id, 'Exam');
  const result = await pool.query(
    `SELECT s.id AS student_id, s.roll_no, s.admission_no, s.first_name, s.last_name,
            m.score, m.max_marks
     FROM students s
     LEFT JOIN marks m ON m.student_id=s.id AND m.class_id=$1 AND m.subject_id=$2
       AND m.exam_id=$3 AND m.deleted_at IS NULL
     WHERE s.class_id=$1 AND s.deleted_at IS NULL
     ORDER BY length(s.roll_no), s.roll_no, s.first_name`,
    [classId, subjectId, examId]);
  res.json(result.rows);
}));

// Save a mark sheet. A blank score leaves that student unchanged.
router.put('/sheet', requirePermission('marks.view'), h(async (req, res) => {
  const body = req.body ?? {};
  const classId = required(body.class_id, 'Class');
  const subjectId = required(body.subject_id, 'Subject');
  const examId = required(body.exam_id, 'Exam');
  const entries: any[] = Array.isArray(body.entries) ? body.entries : [];
  const target = { classId, subjectId };

  const exam = await pool.query('SELECT max_marks FROM exams WHERE id=$1 AND deleted_at IS NULL', [examId]);
  if (!exam.rowCount) throw new HttpError(400, 'Exam not found');
  const subject = await pool.query('SELECT 1 FROM subjects WHERE id=$1 AND deleted_at IS NULL', [subjectId]);
  if (!subject.rowCount) throw new HttpError(400, 'Subject not found');
  const examMax = Number(exam.rows[0].max_marks);

  const client = await pool.connect();
  let saved = 0;
  try {
    await client.query('BEGIN');
    for (const entry of entries) {
      if (entry.score === '' || entry.score === null || entry.score === undefined) continue;
      const score = Number(entry.score);
      const student = await client.query(
        'SELECT first_name FROM students WHERE id=$1 AND class_id=$2 AND deleted_at IS NULL',
        [entry.student_id, classId]);
      if (!student.rowCount) throw new HttpError(400, 'A student in this sheet is no longer in the class');
      const old = await client.query(
        `SELECT id, score, max_marks FROM marks WHERE student_id=$1 AND class_id=$2
         AND subject_id=$3 AND exam_id=$4 AND deleted_at IS NULL FOR UPDATE`,
        [entry.student_id, classId, subjectId, examId]);
      // Existing marks keep the maximum they were entered against.
      const max = old.rowCount ? Number(old.rows[0].max_marks) : examMax;
      if (!Number.isFinite(score) || score < 0 || score > max) {
        throw new HttpError(400, `Marks for ${student.rows[0].first_name} must be between 0 and ${max}`);
      }
      if (old.rowCount) {
        if (Number(old.rows[0].score) === score) continue;
        assertCan(req, 'marks.update', target);
        await client.query('UPDATE marks SET score=$1, entered_by=$2, updated_at=NOW() WHERE id=$3',
          [score, req.user!.id, old.rows[0].id]);
        await log(req, 'update', 'marks', old.rows[0].id,
          { from: Number(old.rows[0].score), to: score }, client);
      } else {
        assertCan(req, 'marks.create', target);
        const added = await client.query(
          `INSERT INTO marks(student_id,class_id,subject_id,exam_id,score,max_marks,entered_by)
           VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
          [entry.student_id, classId, subjectId, examId, score, max, req.user!.id]);
        await log(req, 'create', 'marks', added.rows[0].id, { score }, client);
      }
      saved++;
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
  res.json({ saved });
}));

// Class result for one exam: totals, percentage, rank and pass or fail.
router.get('/results', requirePermission('marks.view'), h(async (req, res) => {
  const classId = required(req.query.class_id, 'Class');
  const examId = required(req.query.exam_id, 'Exam');
  const result = await pool.query(
    `SELECT s.id AS student_id, s.roll_no, s.first_name, s.last_name, m.score, m.max_marks, m.subject_id
     FROM marks m JOIN students s ON s.id=m.student_id AND s.deleted_at IS NULL
     WHERE m.class_id=$1 AND m.exam_id=$2 AND m.deleted_at IS NULL`, [classId, examId]);
  const pass = Number((await getSettings()).pass_percent);
  const subjects = new Set(result.rows.map((r: any) => r.subject_id)).size;

  const students = new Map<string, any>();
  for (const r of result.rows as any[]) {
    const s = students.get(r.student_id) ?? {
      student_id: r.student_id, roll_no: r.roll_no, first_name: r.first_name, last_name: r.last_name,
      score: 0, max: 0, subjects: 0, failed: 0
    };
    s.score += Number(r.score);
    s.max += Number(r.max_marks);
    s.subjects += 1;
    if ((100 * Number(r.score)) / Number(r.max_marks) < pass) s.failed += 1;
    students.set(r.student_id, s);
  }

  const rows = Array.from(students.values()).map(s => ({
    ...s,
    percent: Math.round((10000 * s.score) / s.max) / 100,
    result: s.failed ? 'Fail' : s.subjects < subjects ? 'Incomplete' : 'Pass'
  })).sort((a, b) => b.percent - a.percent);

  // Only students with marks in every subject are ranked; equal percentages share a rank.
  const complete = rows.filter(r => r.subjects === subjects);
  res.json({
    subjects,
    pass_percent: pass,
    rows: rows.map(r => ({
      ...r,
      rank: r.subjects === subjects ? complete.findIndex(c => c.percent === r.percent) + 1 : null
    }))
  });
}));

// Every mark of one student, active or deleted.
router.get('/student/:id', requirePermission('marks.view'), h(async (req, res) => {
  const deleted = req.query.deleted === 'true';
  const result = await pool.query(
    `SELECT m.id, m.score, m.max_marks, m.class_id, m.subject_id, sub.name AS subject_name,
            e.name AS exam_name, e.sort_order, c.name AS class_name, c.section, c.academic_year
     FROM marks m
     JOIN subjects sub ON sub.id=m.subject_id
     JOIN exams e ON e.id=m.exam_id
     JOIN school_classes c ON c.id=m.class_id
     JOIN students s ON s.id=m.student_id AND s.deleted_at IS NULL
     WHERE m.student_id=$1 AND m.deleted_at IS ${deleted ? 'NOT NULL' : 'NULL'}
     ORDER BY c.academic_year, e.sort_order, e.name, sub.name`,
    [String(req.params.id)]);
  res.json(result.rows);
}));

async function find(id: string, deleted: boolean) {
  const found = await pool.query(
    `SELECT id, class_id, subject_id FROM marks WHERE id=$1 AND deleted_at IS ${deleted ? 'NOT NULL' : 'NULL'}`,
    [id]);
  if (!found.rowCount) throw new HttpError(404, 'Marks record not found');
  return found.rows[0];
}

router.delete('/:id', requirePermission('marks.delete'), h(async (req, res) => {
  const m = await find(String(req.params.id), false);
  assertCan(req, 'marks.delete', { classId: m.class_id, subjectId: m.subject_id });
  await pool.query('UPDATE marks SET deleted_at=NOW(), deleted_by=$1 WHERE id=$2', [req.user!.id, m.id]);
  await log(req, 'delete', 'marks', m.id);
  res.status(204).send();
}));

router.post('/:id/restore', requirePermission('marks.restore'), h(async (req, res) => {
  const m = await find(String(req.params.id), true);
  if (!can(req.access!, 'marks.restore', { classId: m.class_id, subjectId: m.subject_id })) {
    throw new HttpError(403, 'Your role does not allow this for that class or subject');
  }
  await pool.query('UPDATE marks SET deleted_at=NULL, deleted_by=NULL WHERE id=$1', [m.id])
    .catch((error: any) => {
      if (error.code === '23505') throw new HttpError(409, 'Newer marks already exist for this exam and subject.');
      throw error;
    });
  await log(req, 'restore', 'marks', m.id);
  res.json({ id: m.id });
}));

export default router;
