import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { pool } from './db';
import { requireAuth, requirePermission, AuthRequest } from './auth';
import userManagementRouter from './userManagement';
import classesRouter from './classes';
import studentsRouter from './students';
import subjectsRouter from './subjects';
import marksRouter from './marks';
import attendanceRouter from './attendance';
import timetableRouter from './timetable';
import rolesRouter from './roles';
import settingsRouter, { getSettings } from './settings';
import { getAccess } from './auth';
import { h, HttpError } from './http';
import { migrate } from './migrate';
import { ensurePrincipal } from './bootstrap';

const app = express();

app.use(cors({ origin: true }));
app.use(express.json({ limit: '1mb' }));

// ============================================
// HEALTH CHECK
// ============================================

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok' });
});

// ============================================
// AUTHENTICATION
// ============================================

// Slows down password guessing: 10 failed tries per address and username in 15 minutes.
const failures = new Map<string, { count: number; until: number }>();

app.post('/api/auth/login', (req, res, next) => {
  const key = `${req.ip}|${String(req.body?.username ?? '').toLowerCase()}`;
  const entry = failures.get(key);
  if (entry && entry.until > Date.now() && entry.count >= 10) {
    return void res.status(429).json({ error: 'Too many failed attempts. Try again in 15 minutes.' });
  }
  res.on('finish', () => {
    if (res.statusCode === 200) return void failures.delete(key);
    if (res.statusCode !== 401) return;
    const old = failures.get(key);
    const live = old && old.until > Date.now();
    failures.set(key, { count: live ? old!.count + 1 : 1, until: Date.now() + 15 * 60_000 });
  });
  next();
}, async (req, res) => {
  try {
    const { username, password } = req.body ?? {};

    if (!username || !password) {
      return res.status(400).json({
        error: 'Username and password are required'
      });
    }

    const found = await pool.query(
      `SELECT id, name, username, password_hash
       FROM users
       WHERE username=$1
         AND is_active=TRUE
         AND deleted_at IS NULL`,
      [username]
    );

    if (
      !found.rowCount ||
      !(await bcrypt.compare(password, found.rows[0].password_hash))
    ) {
      return res.status(401).json({
        error: 'Invalid username or password'
      });
    }

    // Only accounts with at least one active role can sign in.
    const activeRoles = await pool.query(
      `SELECT 1
       FROM user_roles
       WHERE user_id=$1
         AND (expires_on IS NULL OR expires_on >= CURRENT_DATE)
       LIMIT 1`,
      [found.rows[0].id]
    );

    if (!activeRoles.rowCount) {
      return res.status(403).json({
        error: 'Your account has no active role. Please contact the Principal.'
      });
    }

    const secret = process.env.JWT_SECRET;

    if (!secret || secret.length < 32) {
      return res.status(500).json({
        error: 'Server JWT_SECRET must be at least 32 characters'
      });
    }

    const user = found.rows[0];

    const token = jwt.sign(
      { sub: user.id, name: user.name },
      secret,
      { expiresIn: '8h' }
    );

    return res.json({
      token,
      user: {
        id: user.id,
        name: user.name,
        username: user.username
      }
    });
  } catch (err) {
    console.error('Login error:', err);
    return res.status(500).json({
      error: 'Unable to log in'
    });
  }
});

// ============================================
// CLASSES & SECTIONS MODULE
// IMPORTANT: Mount BEFORE userManagementRouter
// ============================================

app.use('/api/classes', classesRouter);
app.use('/api/students', studentsRouter);
app.use('/api/subjects', subjectsRouter);
app.use('/api/marks', marksRouter);
app.use('/api/attendance', attendanceRouter);
app.use('/api/timetable', timetableRouter);
app.use('/api', rolesRouter);
app.use('/api', settingsRouter);

// ============================================
// USER MANAGEMENT MODULE
// ============================================

app.use('/api', userManagementRouter);

// ============================================
// CURRENT USER
// ============================================

app.get('/api/me', requireAuth, h(async (req, res) => {
  res.json({
    ...req.user,
    ...(await getAccess(req.user!.id)),
    settings: await getSettings()
  });
}));

app.post('/api/me/password', requireAuth, h(async (req, res) => {
  const { current, password } = req.body ?? {};
  if (typeof password !== 'string' || password.length < 12) {
    throw new HttpError(400, 'The new password must contain at least 12 characters.');
  }
  const found = await pool.query('SELECT password_hash FROM users WHERE id=$1', [req.user!.id]);
  if (!(await bcrypt.compare(String(current ?? ''), found.rows[0].password_hash))) {
    throw new HttpError(400, 'Your current password is not correct.');
  }
  await pool.query('UPDATE users SET password_hash=$1, updated_at=NOW() WHERE id=$2',
    [await bcrypt.hash(password, 12), req.user!.id]);
  res.json({ ok: true });
}));

// ============================================
// TEACHERS MODULE
// Full Profiles, Add, Edit, Delete,
// Recycle Bin and Restore
// ============================================

const teacherColumns = `
  id,
  user_id,
  employee_code,
  name,
  phone,
  email,
  date_of_birth,
  gender,
  address,
  photo_url,
  qualification,
  experience_years,
  designation,
  joining_date,
  employment_status,
  created_at,
  updated_at
`;

const nullableText = (value: unknown): string | null => {
  if (
    value === null ||
    value === undefined ||
    String(value).trim() === ''
  ) {
    return null;
  }

  return String(value).trim();
};

const nullableNumber = (value: unknown): number | null => {
  if (value === null || value === undefined || value === '') {
    return null;
  }

  const number = Number(value);

  if (!Number.isFinite(number) || number < 0) {
    return NaN;
  }

  return number;
};

const getTeacherInput = (body: Record<string, unknown>) => ({
  employee_code: nullableText(body.employee_code),
  name: String(body.name ?? '').trim(),
  phone: nullableText(body.phone),
  email: nullableText(body.email),
  date_of_birth: nullableText(body.date_of_birth),
  gender: nullableText(body.gender),
  address: nullableText(body.address),
  photo_url: nullableText(body.photo_url),
  qualification: nullableText(body.qualification),
  experience_years: nullableNumber(body.experience_years),
  designation: nullableText(body.designation),
  joining_date: nullableText(body.joining_date),
  employment_status: nullableText(body.employment_status) || 'Active'
});

const validateTeacher = (
  teacher: ReturnType<typeof getTeacherInput>
): string | null => {
  if (!teacher.name) {
    return 'Teacher name is required';
  }

  if (Number.isNaN(teacher.experience_years)) {
    return 'Experience must be a valid non-negative number';
  }

  if (
    !['Active', 'On Leave', 'Resigned'].includes(
      teacher.employment_status
    )
  ) {
    return 'Employment status must be Active, On Leave, or Resigned';
  }

  if (
    teacher.email &&
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(teacher.email)
  ) {
    return 'Please enter a valid email address';
  }

  return null;
};

// View active teachers
app.get(
  '/api/teachers',
  requireAuth,
  requirePermission('teachers.view'),
  async (_req, res) => {
    try {
      const result = await pool.query(`
        SELECT ${teacherColumns}
        FROM teachers
        WHERE deleted_at IS NULL
        ORDER BY name ASC
      `);

      return res.json(result.rows);
    } catch (err) {
      console.error('Load teachers error:', err);
      return res.status(500).json({
        error: 'Unable to load teachers'
      });
    }
  }
);

// Add teacher
app.post(
  '/api/teachers',
  requireAuth,
  requirePermission('teachers.create'),
  async (req: AuthRequest, res) => {
    try {
      const teacher = getTeacherInput(
        (req.body ?? {}) as Record<string, unknown>
      );

      const error = validateTeacher(teacher);

      if (error) {
        return res.status(400).json({ error });
      }

      const result = await pool.query(`
        INSERT INTO teachers (
          employee_code, name, phone, email, date_of_birth,
          gender, address, photo_url, qualification,
          experience_years, designation, joining_date,
          employment_status
        )
        VALUES (
          $1, $2, $3, $4, $5, $6, $7,
          $8, $9, $10, $11, $12, $13
        )
        RETURNING ${teacherColumns}
      `, [
        teacher.employee_code,
        teacher.name,
        teacher.phone,
        teacher.email,
        teacher.date_of_birth,
        teacher.gender,
        teacher.address,
        teacher.photo_url,
        teacher.qualification,
        teacher.experience_years,
        teacher.designation,
        teacher.joining_date,
        teacher.employment_status
      ]);

      await pool.query(`
        INSERT INTO activity_log (
          actor_user_id, action, entity_type, entity_id, details
        )
        VALUES ($1, 'create', 'teacher', $2, $3)
      `, [
        req.user?.id,
        result.rows[0].id,
        JSON.stringify({ name: teacher.name })
      ]);

      return res.status(201).json(result.rows[0]);
    } catch (err: any) {
      if (err.code === '23505') {
        return res.status(409).json({
          error: 'This Employee Code already exists. Please use a different code.'
        });
      }

      console.error('Add teacher error:', err);
      return res.status(500).json({
        error: 'Unable to add teacher'
      });
    }
  }
);

// Edit teacher
app.put(
  '/api/teachers/:id',
  requireAuth,
  requirePermission('teachers.update'),
  async (req: AuthRequest, res) => {
    try {
      const teacher = getTeacherInput(
        (req.body ?? {}) as Record<string, unknown>
      );

      const error = validateTeacher(teacher);

      if (error) {
        return res.status(400).json({ error });
      }

      const result = await pool.query(`
        UPDATE teachers
        SET
          employee_code=$1,
          name=$2,
          phone=$3,
          email=$4,
          date_of_birth=$5,
          gender=$6,
          address=$7,
          photo_url=$8,
          qualification=$9,
          experience_years=$10,
          designation=$11,
          joining_date=$12,
          employment_status=$13,
          updated_at=NOW()
        WHERE id=$14 AND deleted_at IS NULL
        RETURNING ${teacherColumns}
      `, [
        teacher.employee_code,
        teacher.name,
        teacher.phone,
        teacher.email,
        teacher.date_of_birth,
        teacher.gender,
        teacher.address,
        teacher.photo_url,
        teacher.qualification,
        teacher.experience_years,
        teacher.designation,
        teacher.joining_date,
        teacher.employment_status,
        req.params.id
      ]);

      if (!result.rowCount) {
        return res.status(404).json({
          error: 'Teacher not found'
        });
      }

      await pool.query(`
        INSERT INTO activity_log (
          actor_user_id, action, entity_type, entity_id, details
        )
        VALUES ($1, 'update', 'teacher', $2, $3)
      `, [
        req.user?.id,
        req.params.id,
        JSON.stringify({ name: teacher.name })
      ]);

      return res.json(result.rows[0]);
    } catch (err: any) {
      if (err.code === '23505') {
        return res.status(409).json({
          error: 'This Employee Code already exists. Please use a different code.'
        });
      }

      console.error('Update teacher error:', err);
      return res.status(500).json({
        error: 'Unable to update teacher'
      });
    }
  }
);

// Move teacher to Recycle Bin
app.delete(
  '/api/teachers/:id',
  requireAuth,
  requirePermission('teachers.delete'),
  async (req: AuthRequest, res) => {
    try {
      const result = await pool.query(`
        UPDATE teachers
        SET deleted_at=NOW(), deleted_by=$1, updated_at=NOW()
        WHERE id=$2 AND deleted_at IS NULL
        RETURNING id, name
      `, [req.user?.id, req.params.id]);

      if (!result.rowCount) {
        return res.status(404).json({
          error: 'Teacher not found'
        });
      }

      await pool.query(`
        INSERT INTO activity_log (
          actor_user_id, action, entity_type, entity_id, details
        )
        VALUES ($1, 'delete', 'teacher', $2, $3)
      `, [
        req.user?.id,
        req.params.id,
        JSON.stringify({ soft_delete: true })
      ]);

      return res.status(204).send();
    } catch (err) {
      console.error('Delete teacher error:', err);
      return res.status(500).json({
        error: 'Unable to delete teacher'
      });
    }
  }
);

// View Recycle Bin
app.get(
  '/api/teachers/recycle-bin',
  requireAuth,
  requirePermission('teachers.view'),
  async (_req, res) => {
    try {
      const result = await pool.query(`
        SELECT ${teacherColumns}, deleted_at, deleted_by
        FROM teachers
        WHERE deleted_at IS NOT NULL
        ORDER BY deleted_at DESC
      `);

      return res.json(result.rows);
    } catch (err) {
      console.error('Load teacher recycle bin error:', err);
      return res.status(500).json({
        error: 'Unable to load deleted teachers'
      });
    }
  }
);

// Restore teacher from Recycle Bin
app.post(
  '/api/teachers/:id/restore',
  requireAuth,
  requirePermission('teachers.restore'),
  async (req: AuthRequest, res) => {
    try {
      const result = await pool.query(`
        UPDATE teachers
        SET deleted_at=NULL, deleted_by=NULL, updated_at=NOW()
        WHERE id=$1 AND deleted_at IS NOT NULL
        RETURNING ${teacherColumns}
      `, [req.params.id]);

      if (!result.rowCount) {
        return res.status(404).json({
          error: 'Deleted teacher not found'
        });
      }

      await pool.query(`
        INSERT INTO activity_log (
          actor_user_id, action, entity_type, entity_id, details
        )
        VALUES ($1, 'restore', 'teacher', $2, $3)
      `, [
        req.user?.id,
        req.params.id,
        JSON.stringify({ restored: true })
      ]);

      return res.json(result.rows[0]);
    } catch (err: any) {
      if (err.code === '23505') {
        return res.status(409).json({
          error: 'Cannot restore this teacher because the Employee Code is already in use.'
        });
      }

      console.error('Restore teacher error:', err);
      return res.status(500).json({
        error: 'Unable to restore teacher'
      });
    }
  }
);

// ============================================
// ERROR HANDLER
// ============================================

app.use((
  err: unknown,
  _req: express.Request,
  res: express.Response,
  _next: express.NextFunction
) => {
  if (res.headersSent) {
    return;
  }

  if (err instanceof HttpError) {
    return void res.status(err.status).json({ error: err.message });
  }

  // Malformed IDs, dates or times sent by a client.
  if (['22P02', '22007', '22008', '23503'].includes((err as { code?: string })?.code ?? '')) {
    return void res.status(400).json({ error: 'One of the values sent is not valid.' });
  }

  console.error('Unhandled API error:', err);

  res.status(500).json({
    error: 'Unexpected server error'
  });
});

// ============================================
// START SERVER
// ============================================

const port = Number(process.env.PORT || 4000);

migrate()
  .then(ensurePrincipal)
  .then(() => app.listen(port, () => console.log(`API listening on ${port}`)))
  .catch(error => {
    console.error('Could not prepare the database:', error);
    process.exit(1);
  });
