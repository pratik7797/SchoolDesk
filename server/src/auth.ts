
import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { pool } from './db';

export type AuthRequest = Request & {
  user?: { id: string; name: string };
  access?: Access;
};

export async function requireAuth(
  req: AuthRequest,
  res: Response,
  next: NextFunction
) {
  try {
    const header = req.headers.authorization;

    if (!header?.startsWith('Bearer ')) {
      return res.status(401).json({
        error: 'Authentication required',
      });
    }

    const secret = process.env.JWT_SECRET;

    if (!secret || secret.length < 32) {
      return res.status(500).json({
        error: 'Server JWT_SECRET must be at least 32 characters',
      });
    }

    const payload = jwt.verify(
      header.slice(7),
      secret
    ) as { sub: string; name: string };

    const result = await pool.query(
      `SELECT id, name
       FROM users
       WHERE id = $1
         AND is_active = TRUE
         AND deleted_at IS NULL`,
      [payload.sub]
    );

    if (!result.rowCount) {
      return res.status(401).json({
        error: 'Account inactive or unavailable',
      });
    }

    req.user = result.rows[0];

    return next();
  } catch {
    return res.status(401).json({
      error: 'Invalid or expired token',
    });
  }
}

export type Grant = {
  key: string;
  class_id: string | null;
  subject_id: string | null;
};

export type Access = {
  roles: string[];
  grants: Grant[];
  overrides: Record<string, boolean>;
};

export async function getAccess(userId: string): Promise<Access> {
  const rows = await pool.query(
    `SELECT r.name AS role, rp.permission_key AS key, ur.class_id, ur.subject_id
     FROM user_roles ur
     JOIN roles r ON r.id = ur.role_id
     LEFT JOIN role_permissions rp ON rp.role_id = r.id
     WHERE ur.user_id = $1
       AND (ur.expires_on IS NULL OR ur.expires_on >= CURRENT_DATE)`,
    [userId]
  );
  const overrides = await pool.query(
    'SELECT permission_key, allowed FROM user_permission_overrides WHERE user_id = $1',
    [userId]
  );
  return {
    roles: Array.from(new Set<string>(rows.rows.map((r: any) => r.role))),
    grants: rows.rows
      .filter((r: any) => r.key)
      .map((r: any) => ({ key: r.key, class_id: r.class_id, subject_id: r.subject_id })),
    overrides: Object.fromEntries(
      overrides.rows.map((r: any) => [r.permission_key, r.allowed])
    )
  };
}

/**
 * Without a target: "may this user do this anywhere?"
 * With a target: Class Teachers are limited to their class and
 * Subject Teachers to their subject. A user override wins over roles,
 * but never helps an account that has no active role.
 */
export function can(
  access: Access,
  permission: string,
  target?: { classId?: string | null; subjectId?: string | null }
): boolean {
  if (!access.roles.length) return false;
  if (permission in access.overrides) return access.overrides[permission];
  return access.grants.some(g =>
    (g.key === '*' || g.key === permission) &&
    (!target ||
      ((!g.class_id || g.class_id === target.classId) &&
        (!g.subject_id || g.subject_id === target.subjectId)))
  );
}

export function requirePermission(permission: string) {
  return async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      const userId = req.user?.id;
      if (!userId) {
        return res.status(401).json({ error: 'Authentication required' });
      }
      const access = await getAccess(userId);
      if (!can(access, permission)) {
        return res.status(403).json({
          error: 'You do not have permission to perform this action'
        });
      }
      req.access = access;
      return next();
    } catch (error) {
      return next(error);
    }
  };
}

export async function requirePrincipal(
  req: AuthRequest,
  res: Response,
  next: NextFunction
) {
  try {
    const access = await getAccess(req.user!.id);
    if (!access.roles.includes('Principal')) {
      return res.status(403).json({ error: 'Only an active Principal can do this.' });
    }
    req.access = access;
    return next();
  } catch (error) {
    return next(error);
  }
}
