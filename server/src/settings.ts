import { Router, RequestHandler } from 'express';
import { pool } from './db';
import { requireAuth, requirePrincipal } from './auth';
import { h, HttpError, required, log } from './http';

export const moduleNames = ['marks', 'attendance', 'timetable'];

export async function getSettings() {
  const result = await pool.query('SELECT school_name, academic_year, modules, pass_percent FROM school_settings');
  return result.rows[0];
}

// Blocks the API of a module that the Principal has switched off.
export const requireModule = (name: string): RequestHandler => (_req, res, next) => {
  getSettings().then(s => {
    if (s.modules[name]) return next();
    res.status(403).json({ error: `The ${name} module is switched off for this school.` });
  }).catch(next);
};

const router = Router();
router.use(requireAuth);

router.get('/settings', h(async (_req, res) => res.json(await getSettings())));

router.put('/settings', requirePrincipal, h(async (req, res) => {
  const body = req.body ?? {};
  const modules = Object.fromEntries(moduleNames.map(n => [n, body.modules?.[n] === true]));
  const pass = body.pass_percent === undefined ? null : Number(body.pass_percent);
  if (pass !== null && !(pass >= 0 && pass <= 100)) throw new HttpError(400, 'Pass mark must be between 0 and 100');
  await pool.query(`UPDATE school_settings SET school_name=$1, academic_year=$2, modules=$3,
    pass_percent=COALESCE($4, pass_percent)`, [
    required(body.school_name, 'School name', 160),
    required(body.academic_year, 'Academic year', 20),
    JSON.stringify(modules),
    pass
  ]);
  await log(req, 'update', 'settings', null, { modules });
  res.json(await getSettings());
}));

router.get('/exams', h(async (_req, res) => {
  const result = await pool.query(
    'SELECT id, name, max_marks, sort_order FROM exams WHERE deleted_at IS NULL ORDER BY sort_order, name');
  res.json(result.rows);
}));

router.post('/exams', requirePrincipal, h(async (req, res) => {
  const name = required(req.body?.name, 'Exam name', 80);
  const max = Number(req.body?.max_marks);
  if (!(max > 0 && max <= 1000)) throw new HttpError(400, 'Maximum marks must be between 1 and 1000');
  // Adding the name of a removed exam brings it back.
  const result = await pool.query(
    `INSERT INTO exams(name,max_marks,sort_order)
     VALUES($1,$2,(SELECT COALESCE(MAX(sort_order),0)+1 FROM exams))
     ON CONFLICT(name) DO UPDATE SET max_marks=EXCLUDED.max_marks, deleted_at=NULL, deleted_by=NULL
     WHERE exams.deleted_at IS NOT NULL RETURNING id`, [name, max]);
  if (!result.rowCount) throw new HttpError(409, 'That exam already exists');
  await log(req, 'create', 'exam', result.rows[0].id, { name });
  res.status(201).json(result.rows[0]);
}));

router.delete('/exams/:id', requirePrincipal, h(async (req, res) => {
  const id = String(req.params.id);
  await pool.query('UPDATE exams SET deleted_at=NOW(), deleted_by=$1 WHERE id=$2', [req.user!.id, id]);
  await log(req, 'delete', 'exam', id);
  res.status(204).send();
}));

router.get('/activity', requirePrincipal, h(async (_req, res) => {
  const result = await pool.query(
    `SELECT a.id, a.action, a.entity_type, a.created_at, u.name AS actor
     FROM activity_log a LEFT JOIN users u ON u.id=a.actor_user_id
     ORDER BY a.created_at DESC LIMIT 50`);
  res.json(result.rows);
}));

export default router;
