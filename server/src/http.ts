import { Response, RequestHandler } from 'express';
import { AuthRequest, can } from './auth';
import { Pool, PoolClient } from 'pg';
import { pool } from './db';

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

// Wraps an async route so that thrown errors reach the central error handler.
export const h = (
  fn: (req: AuthRequest, res: Response) => Promise<unknown>
): RequestHandler => (req, res, next) => {
  fn(req as AuthRequest, res).catch(next);
};

export const text = (value: unknown): string | null => {
  const s = String(value ?? '').trim();
  return s === '' ? null : s;
};

export const required = (value: unknown, label: string, max = 200): string => {
  const s = text(value);
  if (!s) throw new HttpError(400, `${label} is required`);
  if (s.length > max) throw new HttpError(400, `${label} cannot exceed ${max} characters`);
  return s;
};

export const isoDate = (value: unknown, label: string): string | null => {
  const s = text(value);
  if (!s) return null;
  const parsed = new Date(`${s}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(parsed.getTime()) ||
      parsed.toISOString().slice(0, 10) !== s) {
    throw new HttpError(400, `${label} must be a valid date`);
  }
  return s;
};

export function assertCan(
  req: AuthRequest,
  permission: string,
  target: { classId?: string | null; subjectId?: string | null }
) {
  if (!can(req.access!, permission, target)) {
    throw new HttpError(403, 'Your role does not allow this for that class or subject');
  }
}

export async function log(
  req: AuthRequest,
  action: string,
  entity: string,
  id: string | null,
  details: Record<string, unknown> = {},
  db: Pick<PoolClient, 'query'> | Pool = pool
) {
  await db.query(
    `INSERT INTO activity_log(actor_user_id,action,entity_type,entity_id,details)
     VALUES($1,$2,$3,$4,$5)`,
    [req.user!.id, action, entity, id, JSON.stringify(details)]
  );
}
