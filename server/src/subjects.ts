import { Router } from 'express';
import { pool } from './db';
import { requireAuth, requirePermission } from './auth';
import { h, HttpError, text, required, log } from './http';

const router = Router();
router.use(requireAuth);

const list = (deleted: boolean) => h(async (_req, res) => {
  const result = await pool.query(
    `SELECT id, name, code FROM subjects WHERE deleted_at IS ${deleted ? 'NOT NULL' : 'NULL'} ORDER BY name`);
  res.json(result.rows);
});

router.get('/', requirePermission('subjects.view'), list(false));
router.get('/recycle-bin', requirePermission('subjects.restore'), list(true));

async function assertUnique(name: string, id: string | null) {
  const found = await pool.query(
    `SELECT 1 FROM subjects WHERE lower(name)=lower($1) AND deleted_at IS NULL
     AND ($2::uuid IS NULL OR id<>$2::uuid)`, [name, id]);
  if (found.rowCount) throw new HttpError(409, 'A subject with that name already exists');
}

router.post('/', requirePermission('subjects.create'), h(async (req, res) => {
  const name = required(req.body?.name, 'Subject name', 120);
  await assertUnique(name, null);
  const result = await pool.query('INSERT INTO subjects(name,code) VALUES($1,$2) RETURNING id',
    [name, text(req.body?.code)]);
  await log(req, 'create', 'subject', result.rows[0].id, { name });
  res.status(201).json(result.rows[0]);
}));

router.put('/:id', requirePermission('subjects.update'), h(async (req, res) => {
  const id = String(req.params.id);
  const name = required(req.body?.name, 'Subject name', 120);
  await assertUnique(name, id);
  const result = await pool.query(
    'UPDATE subjects SET name=$1, code=$2, updated_at=NOW() WHERE id=$3 AND deleted_at IS NULL',
    [name, text(req.body?.code), id]);
  if (!result.rowCount) throw new HttpError(404, 'Subject not found');
  await log(req, 'update', 'subject', id, { name });
  res.json({ id });
}));

router.delete('/:id', requirePermission('subjects.delete'), h(async (req, res) => {
  const id = String(req.params.id);
  const used = await pool.query(
    `SELECT (SELECT COUNT(*) FROM timetable_entries WHERE subject_id=$1 AND deleted_at IS NULL)
          + (SELECT COUNT(*) FROM user_roles WHERE subject_id=$1) AS total`, [id]);
  if (Number(used.rows[0].total) > 0) {
    throw new HttpError(409, 'This subject is used in the timetable or a teacher assignment.');
  }
  const result = await pool.query(
    'UPDATE subjects SET deleted_at=NOW(), deleted_by=$1 WHERE id=$2 AND deleted_at IS NULL',
    [req.user!.id, id]);
  if (!result.rowCount) throw new HttpError(404, 'Subject not found');
  await log(req, 'delete', 'subject', id);
  res.status(204).send();
}));

router.post('/:id/restore', requirePermission('subjects.restore'), h(async (req, res) => {
  const id = String(req.params.id);
  const found = await pool.query('SELECT name FROM subjects WHERE id=$1 AND deleted_at IS NOT NULL', [id]);
  if (!found.rowCount) throw new HttpError(404, 'Deleted subject not found');
  await assertUnique(found.rows[0].name, id);
  await pool.query('UPDATE subjects SET deleted_at=NULL, deleted_by=NULL WHERE id=$1', [id]);
  await log(req, 'restore', 'subject', id);
  res.json({ id });
}));

export default router;
