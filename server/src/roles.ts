import { Router } from 'express';
import { pool } from './db';
import { requireAuth, requirePrincipal } from './auth';
import { h, HttpError, required, log } from './http';

export const catalog: Record<string, string[]> = {
  students: ['view', 'create', 'update', 'delete', 'restore'],
  marks: ['view', 'create', 'update', 'delete', 'restore'],
  attendance: ['view', 'mark'],
  teachers: ['view', 'create', 'update', 'delete', 'restore'],
  classes: ['view', 'create', 'update', 'delete', 'restore'],
  subjects: ['view', 'create', 'update', 'delete', 'restore'],
  timetable: ['view', 'create', 'update', 'delete', 'restore']
};
const keys = Object.entries(catalog).flatMap(([m, actions]) => actions.map(a => `${m}.${a}`));

const router = Router();
router.use(['/roles', '/permissions'], requireAuth, requirePrincipal);

router.get('/permissions', h(async (_req, res) => res.json(catalog)));

router.get('/roles', h(async (_req, res) => {
  const result = await pool.query(
    `SELECT r.id, r.name, r.is_system,
       COALESCE(array_agg(rp.permission_key) FILTER (WHERE rp.permission_key IS NOT NULL), '{}') AS permissions
     FROM roles r LEFT JOIN role_permissions rp ON rp.role_id=r.id
     GROUP BY r.id ORDER BY r.is_system DESC, r.name`);
  res.json(result.rows);
}));

router.post('/roles', h(async (req, res) => {
  const name = required(req.body?.name, 'Role name', 80);
  const result = await pool.query(
    'INSERT INTO roles(name) VALUES($1) ON CONFLICT(name) DO NOTHING RETURNING id', [name]);
  if (!result.rowCount) throw new HttpError(409, 'That role already exists');
  await log(req, 'create', 'role', result.rows[0].id, { name });
  res.status(201).json(result.rows[0]);
}));

async function editableRole(id: string) {
  const found = await pool.query('SELECT id, name, is_system FROM roles WHERE id=$1', [id]);
  if (!found.rowCount) throw new HttpError(404, 'Role not found');
  if (found.rows[0].name === 'Principal') throw new HttpError(400, 'The Principal role always has full access.');
  return found.rows[0];
}

router.put('/roles/:id/permissions', h(async (req, res) => {
  const role = await editableRole(String(req.params.id));
  const wanted: string[] = Array.isArray(req.body?.permissions) ? req.body.permissions : [];
  if (wanted.some(k => !keys.includes(k))) throw new HttpError(400, 'Unknown permission');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('DELETE FROM role_permissions WHERE role_id=$1', [role.id]);
    for (const key of new Set(wanted)) {
      await client.query('INSERT INTO role_permissions(role_id,permission_key) VALUES($1,$2)', [role.id, key]);
    }
    await log(req, 'permissions', 'role', role.id, { permissions: wanted }, client);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
  res.json({ ok: true });
}));

router.delete('/roles/:id', h(async (req, res) => {
  const role = await editableRole(String(req.params.id));
  if (role.is_system) throw new HttpError(400, 'Built-in roles cannot be deleted.');
  const used = await pool.query('SELECT 1 FROM user_roles WHERE role_id=$1 LIMIT 1', [role.id]);
  if (used.rowCount) throw new HttpError(409, 'Remove this role from all accounts first.');
  await pool.query('DELETE FROM roles WHERE id=$1', [role.id]);
  await log(req, 'delete', 'role', role.id, { name: role.name });
  res.status(204).send();
}));

// Per-teacher exceptions on top of their roles.
router.get('/permissions/users/:id', h(async (req, res) => {
  const result = await pool.query(
    'SELECT permission_key, allowed FROM user_permission_overrides WHERE user_id=$1',
    [String(req.params.id)]);
  res.json(Object.fromEntries(result.rows.map((r: any) => [r.permission_key, r.allowed])));
}));

router.put('/permissions/users/:id', h(async (req, res) => {
  const userId = String(req.params.id);
  const key = String(req.body?.permission_key);
  const allowed = req.body?.allowed;
  if (!keys.includes(key)) throw new HttpError(400, 'Unknown permission');
  const principal = await pool.query(
    `SELECT 1 FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE ur.user_id=$1 AND r.name='Principal'`,
    [userId]);
  if (principal.rowCount) throw new HttpError(400, 'A Principal always has full access.');
  if (typeof allowed === 'boolean') {
    await pool.query(
      `INSERT INTO user_permission_overrides(user_id,permission_key,allowed) VALUES($1,$2,$3)
       ON CONFLICT(user_id,permission_key) DO UPDATE SET allowed=EXCLUDED.allowed`, [userId, key, allowed]);
  } else {
    await pool.query('DELETE FROM user_permission_overrides WHERE user_id=$1 AND permission_key=$2', [userId, key]);
  }
  await log(req, 'permission_override', 'user', userId, { key, allowed });
  res.json({ ok: true });
}));

export default router;
