
import {
  Router,
  Request,
  Response,
  NextFunction,
  RequestHandler
} from 'express';
import bcrypt from 'bcryptjs';
import { PoolClient } from 'pg';
import { pool } from './db';
import { requireAuth, requirePrincipal, AuthRequest } from './auth';

const router = Router();

type RoleAssignment = {
  role_id: string;
  class_id?: string | null;
  subject_id?: string | null;
  expires_on?: string | null;
};

type UserBody = {
  name?: string;
  username?: string;
  password?: string;
  is_active?: boolean;
  roles?: RoleAssignment[];
  assignments?: RoleAssignment[];
  teacher_id?: string | null;
};

const asyncHandler = (
  handler: (
    req: Request,
    res: Response,
    next: NextFunction
  ) => Promise<unknown>
): RequestHandler => (req, res, next) => {
  Promise.resolve(handler(req, res, next)).catch(next);
};

// Safely read a route parameter as a string.
function getUserIdParam(req: Request): string {
  const value = req.params.id;
  return typeof value === 'string' ? value : value?.[0] ?? '';
}

// Guard only this router's own paths. A bare router.use() here would also
// block every other /api route for teachers.
router.use('/users', requireAuth, requirePrincipal);

async function lockPrincipalChanges(client: PoolClient) {
  await client.query('SELECT pg_advisory_xact_lock(741852963)');
}

async function ensureActivePrincipal(client: PoolClient) {
  const result = await client.query(
    `SELECT COUNT(DISTINCT u.id)::int AS total
     FROM users u
     JOIN user_roles ur ON ur.user_id = u.id
     JOIN roles r ON r.id = ur.role_id
     WHERE r.name = 'Principal'
       AND u.is_active = TRUE
       AND u.deleted_at IS NULL
       AND (ur.expires_on IS NULL OR ur.expires_on >= CURRENT_DATE)`
  );

  if (result.rows[0].total < 1) {
    throw new Error('At least one active Principal account must remain.');
  }
}

async function validateAssignments(
  client: PoolClient,
  assignments: RoleAssignment[]
) {
  if (!Array.isArray(assignments)) {
    throw new Error('Roles must be provided as an array.');
  }

  const seen = new Set<string>();

  for (const assignment of assignments) {
    if (!assignment.role_id) {
      throw new Error('Every role assignment needs a role_id.');
    }

    const roleResult = await client.query(
      'SELECT name FROM roles WHERE id = $1',
      [assignment.role_id]
    );

    if (!roleResult.rowCount) {
      throw new Error('One of the selected roles does not exist.');
    }

    const roleName = roleResult.rows[0].name;
    const classId = assignment.class_id || null;
    const subjectId = assignment.subject_id || null;

    if (roleName === 'Class Teacher' && !classId) {
      throw new Error('A Class Teacher assignment requires a class.');
    }

    if (roleName === 'Subject Teacher' && !subjectId) {
      throw new Error('A Subject Teacher assignment requires a subject.');
    }

    if (roleName !== 'Class Teacher' && classId) {
      throw new Error('Only Class Teacher assignments can have a class.');
    }

    if (roleName !== 'Subject Teacher' && subjectId) {
      throw new Error('Only Subject Teacher assignments can have a subject.');
    }

    const key = `${assignment.role_id}:${classId || ''}:${subjectId || ''}`;

    if (seen.has(key)) {
      throw new Error('Duplicate role assignments are not allowed.');
    }

    seen.add(key);

    if (classId) {
      const classResult = await client.query(
        'SELECT id FROM school_classes WHERE id = $1 AND deleted_at IS NULL',
        [classId]
      );

      if (!classResult.rowCount) {
        throw new Error('A selected class does not exist.');
      }
    }

    if (subjectId) {
      const subjectResult = await client.query(
        'SELECT id FROM subjects WHERE id = $1 AND deleted_at IS NULL',
        [subjectId]
      );

      if (!subjectResult.rowCount) {
        throw new Error('A selected subject does not exist.');
      }
    }

    if (assignment.expires_on) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(assignment.expires_on)) {
        throw new Error('Role expiry dates must use YYYY-MM-DD format.');
      }
    }
  }
}

async function insertAssignments(
  client: PoolClient,
  userId: string,
  assignments: RoleAssignment[]
) {
  for (const assignment of assignments) {
    await client.query(
      `INSERT INTO user_roles
       (user_id, role_id, class_id, subject_id, expires_on)
       VALUES ($1, $2, $3, $4, $5)`,
      [
        userId,
        assignment.role_id,
        assignment.class_id || null,
        assignment.subject_id || null,
        assignment.expires_on || null
      ]
    );
  }
}

async function logActivity(
  client: PoolClient,
  actorId: string,
  action: string,
  userId: string,
  details: Record<string, unknown> = {}
) {
  await client.query(
    `INSERT INTO activity_log
     (actor_user_id, action, entity_type, entity_id, details)
     VALUES ($1, $2, 'user', $3, $4)`,
    [actorId, action, userId, JSON.stringify(details)]
  );
}

function validPassword(password: unknown): password is string {
  return typeof password === 'string' && password.length >= 12;
}

// List active accounts.
router.get('/users', asyncHandler(async (_req, res) => {
  const result = await pool.query(
    `SELECT
       u.id,
       u.name,
       u.username,
       u.is_active,
       u.created_at,
       COALESCE(
         json_agg(
           json_build_object(
             'assignment_id', ur.id,
             'role_id', r.id,
             'role_name', r.name,
             'class_id', ur.class_id,
             'subject_id', ur.subject_id,
             'expires_on', ur.expires_on
           )
         ) FILTER (WHERE ur.id IS NOT NULL),
         '[]'
       ) AS roles,
       t.id AS teacher_id,
       t.employee_code
     FROM users u
     LEFT JOIN user_roles ur
       ON ur.user_id = u.id
       AND (ur.expires_on IS NULL OR ur.expires_on >= CURRENT_DATE)
     LEFT JOIN roles r ON r.id = ur.role_id
     LEFT JOIN teachers t ON t.user_id = u.id AND t.deleted_at IS NULL
     WHERE u.deleted_at IS NULL
     GROUP BY u.id, t.id, t.employee_code
     ORDER BY u.created_at DESC`
  );

  res.json(result.rows);
}));

// List deleted accounts.
router.get('/users/recycle-bin', asyncHandler(async (_req, res) => {
  const result = await pool.query(
    `SELECT id, name, username, is_active, created_at, deleted_at
     FROM users
     WHERE deleted_at IS NOT NULL
     ORDER BY deleted_at DESC`
  );

  res.json(result.rows);
}));

// Create a user account.
router.post('/users', asyncHandler(async (req, res) => {
  const body = req.body as UserBody;
  const name = body.name?.trim();
  const username = body.username?.trim();
  const password = body.password;

  // Accept both frontend "assignments" and older "roles" payloads.
  const assignments = body.assignments ?? body.roles ?? [];

  const actorId = (req as AuthRequest).user!.id;

  if (!name || !username || !validPassword(password)) {
    return res.status(400).json({
      error: 'Name, username and a password of at least 12 characters are required.'
    });
  }

  if (!/^[a-zA-Z0-9._-]{3,50}$/.test(username)) {
    return res.status(400).json({
      error: 'Username must be 3–50 characters and use letters, numbers, dots, underscores or hyphens.'
    });
  }

  const client = await pool.connect();

  try {
    await client.query('BEGIN');
    await lockPrincipalChanges(client);

    await validateAssignments(client, assignments);

    const passwordHash = await bcrypt.hash(password, 12);

    const userResult = await client.query(
      `INSERT INTO users (name, username, password_hash, is_active)
       VALUES ($1, $2, $3, $4)
       RETURNING id, name, username, is_active`,
      [name, username, passwordHash, body.is_active ?? true]
    );

    const userId = userResult.rows[0].id;

    await insertAssignments(client, userId, assignments);

    if (body.teacher_id) {
      const teacherResult = await client.query(
        `UPDATE teachers
         SET user_id = $1, updated_at = NOW()
         WHERE id = $2 AND deleted_at IS NULL AND user_id IS NULL`,
        [userId, body.teacher_id]
      );

      if (!teacherResult.rowCount) {
        throw new Error('Teacher profile not found or already linked to an account.');
      }
    }

    await ensureActivePrincipal(client);

    await logActivity(client, actorId, 'user.created', userId, {
      username,
      role_count: assignments.length
    });

    await client.query('COMMIT');

    res.status(201).json(userResult.rows[0]);
  } catch (error) {
    await client.query('ROLLBACK');

    if ((error as { code?: string }).code === '23505') {
      return res.status(409).json({
        error: 'That username or teacher account link already exists.'
      });
    }

    const message = error instanceof Error
      ? error.message
      : 'Could not create account.';

    res.status(400).json({ error: message });
  } finally {
    client.release();
  }
}));

// Replace a user's role assignments.
router.put('/users/:id/roles', asyncHandler(async (req, res) => {
  const userId = getUserIdParam(req);
  const assignments = req.body.roles as RoleAssignment[];
  const actorId = (req as AuthRequest).user!.id;
  const client = await pool.connect();

  try {
    await client.query('BEGIN');
    await lockPrincipalChanges(client);

    const userResult = await client.query(
      'SELECT id FROM users WHERE id = $1 AND deleted_at IS NULL FOR UPDATE',
      [userId]
    );

    if (!userResult.rowCount) {
      await client.query('ROLLBACK');
      return res.status(404).json({
        error: 'User account not found.'
      });
    }

    await validateAssignments(client, assignments);

    await client.query(
      'DELETE FROM user_roles WHERE user_id = $1',
      [userId]
    );

    await insertAssignments(client, userId, assignments);

    await ensureActivePrincipal(client);

    await logActivity(client, actorId, 'user.roles_updated', userId, {
      role_count: assignments.length
    });

    await client.query('COMMIT');

    res.json({
      message: 'Role assignments updated successfully.'
    });
  } catch (error) {
    await client.query('ROLLBACK');

    res.status(400).json({
      error: error instanceof Error
        ? error.message
        : 'Could not update roles.'
    });
  } finally {
    client.release();
  }
}));

// Activate or deactivate an account.
router.patch('/users/:id/status', asyncHandler(async (req, res) => {
  const userId = getUserIdParam(req);
  const isActive = req.body.is_active;
  const actorId = (req as AuthRequest).user!.id;
  const client = await pool.connect();

  if (typeof isActive !== 'boolean') {
    client.release();
    return res.status(400).json({
      error: 'is_active must be true or false.'
    });
  }

  try {
    await client.query('BEGIN');
    await lockPrincipalChanges(client);

    const result = await client.query(
      `UPDATE users
       SET is_active = $1, updated_at = NOW()
       WHERE id = $2 AND deleted_at IS NULL
       RETURNING id`,
      [isActive, userId]
    );

    if (!result.rowCount) {
      await client.query('ROLLBACK');
      return res.status(404).json({
        error: 'User account not found.'
      });
    }

    await ensureActivePrincipal(client);

    await logActivity(
      client,
      actorId,
      isActive ? 'user.activated' : 'user.deactivated',
      userId
    );

    await client.query('COMMIT');

    res.json({
      message: isActive ? 'Account activated.' : 'Account deactivated.'
    });
  } catch (error) {
    await client.query('ROLLBACK');

    res.status(400).json({
      error: error instanceof Error
        ? error.message
        : 'Could not update account status.'
    });
  } finally {
    client.release();
  }
}));

// Reset a user's password.
router.patch('/users/:id/password', asyncHandler(async (req, res) => {
  const userId = getUserIdParam(req);
  const password = req.body.password;
  const actorId = (req as AuthRequest).user!.id;

  if (!validPassword(password)) {
    return res.status(400).json({
      error: 'The new password must contain at least 12 characters.'
    });
  }

  const passwordHash = await bcrypt.hash(password, 12);

  const result = await pool.query(
    `UPDATE users
     SET password_hash = $1, updated_at = NOW()
     WHERE id = $2 AND deleted_at IS NULL
     RETURNING id`,
    [passwordHash, userId]
  );

  if (!result.rowCount) {
    return res.status(404).json({
      error: 'User account not found.'
    });
  }

  await pool.query(
    `INSERT INTO activity_log
     (actor_user_id, action, entity_type, entity_id, details)
     VALUES ($1, 'user.password_reset', 'user', $2, '{}'::jsonb)`,
    [actorId, userId]
  );

  res.json({
    message: 'Password reset successfully.'
  });
}));

// Soft-delete an account.
router.delete('/users/:id', asyncHandler(async (req, res) => {
  const userId = getUserIdParam(req);
  const actorId = (req as AuthRequest).user!.id;
  const client = await pool.connect();

  try {
    await client.query('BEGIN');
    await lockPrincipalChanges(client);

    const result = await client.query(
      `UPDATE users
       SET is_active = FALSE,
           deleted_at = NOW(),
           deleted_by = $1,
           updated_at = NOW()
       WHERE id = $2 AND deleted_at IS NULL
       RETURNING id`,
      [actorId, userId]
    );

    if (!result.rowCount) {
      await client.query('ROLLBACK');
      return res.status(404).json({
        error: 'User account not found.'
      });
    }

    await ensureActivePrincipal(client);

    await logActivity(client, actorId, 'user.deleted', userId);

    await client.query('COMMIT');

    res.json({
      message: 'Account moved to Recycle Bin.'
    });
  } catch (error) {
    await client.query('ROLLBACK');

    res.status(400).json({
      error: error instanceof Error
        ? error.message
        : 'Could not delete account.'
    });
  } finally {
    client.release();
  }
}));

// Restore an account. It remains inactive until explicitly activated.
router.post('/users/:id/restore', asyncHandler(async (req, res) => {
  const userId = getUserIdParam(req);
  const actorId = (req as AuthRequest).user!.id;

  const result = await pool.query(
    `UPDATE users
     SET deleted_at = NULL,
         deleted_by = NULL,
         is_active = FALSE,
         updated_at = NOW()
     WHERE id = $1 AND deleted_at IS NOT NULL
     RETURNING id, name, username, is_active`,
    [userId]
  );

  if (!result.rowCount) {
    return res.status(404).json({
      error: 'Deleted account not found.'
    });
  }

  await pool.query(
    `INSERT INTO activity_log
     (actor_user_id, action, entity_type, entity_id, details)
     VALUES ($1, 'user.restored', 'user', $2, '{}'::jsonb)`,
    [actorId, userId]
  );

  res.json({
    message: 'Account restored. Activate it when you are ready.',
    user: result.rows[0]
  });
}));

export default router;
