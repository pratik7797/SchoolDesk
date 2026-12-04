import { Router, Response } from 'express';
import { pool } from './db';
import {
  requireAuth,
  requirePermission,
  AuthRequest
} from './auth';

const router = Router();

// ============================================
// CLASS INPUT VALIDATION
// ============================================

type ClassInput = {
  name: string;
  section: string;
  academic_year: string;
};

const getClassInput = (body: Record<string, unknown>): ClassInput => ({
  name: String(body.name ?? '').trim(),
  section: String(body.section ?? '').trim(),
  academic_year: String(body.academic_year ?? '').trim()
});

const validateClass = (schoolClass: ClassInput): string | null => {
  if (!schoolClass.name) return 'Class name is required';
  if (!schoolClass.section) return 'Section is required';
  if (!schoolClass.academic_year) return 'Academic year is required';

  if (schoolClass.name.length > 80) {
    return 'Class name cannot exceed 80 characters';
  }

  if (schoolClass.section.length > 40) {
    return 'Section cannot exceed 40 characters';
  }

  if (schoolClass.academic_year.length > 20) {
    return 'Academic year cannot exceed 20 characters';
  }

  return null;
};

// ============================================
// ACTIVITY LOG
// ============================================

async function logClassActivity(
  client: any,
  actorId: string,
  action: string,
  classId: string,
  details: Record<string, unknown> = {}
) {
  await client.query(
    `INSERT INTO activity_log (
      actor_user_id,
      action,
      entity_type,
      entity_id,
      details
    )
    VALUES ($1, $2, 'school_class', $3, $4)`,
    [actorId, action, classId, JSON.stringify(details)]
  );
}

// ============================================
// VIEW ACTIVE CLASSES
// ============================================

router.get(
  '/',
  requireAuth,
  requirePermission('classes.view'),
  async (_req, res) => {
    try {
      const result = await pool.query(`
        SELECT
          id,
          name,
          section,
          academic_year,
          created_at,
          updated_at
        FROM school_classes
        WHERE deleted_at IS NULL
        ORDER BY name ASC, section ASC
      `);

      return res.json(result.rows);
    } catch (err) {
      console.error('Load classes error:', err);
      return res.status(500).json({
        error: 'Unable to load classes'
      });
    }
  }
);

// ============================================
// VIEW RECYCLE BIN
// ============================================

router.get(
  '/recycle-bin',
  requireAuth,
  requirePermission('classes.view'),
  async (_req, res) => {
    try {
      const result = await pool.query(`
        SELECT
          id,
          name,
          section,
          academic_year,
          created_at,
          updated_at,
          deleted_at,
          deleted_by
        FROM school_classes
        WHERE deleted_at IS NOT NULL
        ORDER BY deleted_at DESC
      `);

      return res.json(result.rows);
    } catch (err) {
      console.error('Load class recycle bin error:', err);
      return res.status(500).json({
        error: 'Unable to load deleted classes'
      });
    }
  }
);

// ============================================
// ADD CLASS
// ============================================

router.post(
  '/',
  requireAuth,
  requirePermission('classes.create'),
  async (req: AuthRequest, res: Response) => {
    try {
      const schoolClass = getClassInput(
        (req.body ?? {}) as Record<string, unknown>
      );

      const error = validateClass(schoolClass);

      if (error) {
        return res.status(400).json({ error });
      }

      const client = await pool.connect();

      try {
        await client.query('BEGIN');

        const result = await client.query(`
          INSERT INTO school_classes (
            name,
            section,
            academic_year
          )
          VALUES ($1, $2, $3)
          RETURNING
            id,
            name,
            section,
            academic_year,
            created_at,
            updated_at
        `, [
          schoolClass.name,
          schoolClass.section,
          schoolClass.academic_year
        ]);

        await logClassActivity(
          client,
          req.user!.id,
          'create',
          result.rows[0].id,
          {
            name: schoolClass.name,
            section: schoolClass.section,
            academic_year: schoolClass.academic_year
          }
        );

        await client.query('COMMIT');
        return res.status(201).json(result.rows[0]);
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    } catch (err: any) {
      if (err.code === '23505') {
        return res.status(409).json({
          error: 'This class, section and academic year combination already exists.'
        });
      }

      console.error('Add class error:', err);
      return res.status(500).json({
        error: 'Unable to add class'
      });
    }
  }
);

// ============================================
// EDIT CLASS
// ============================================

router.put(
  '/:id',
  requireAuth,
  requirePermission('classes.update'),
  async (req: AuthRequest, res: Response) => {
    try {
      const schoolClass = getClassInput(
        (req.body ?? {}) as Record<string, unknown>
      );

      const error = validateClass(schoolClass);

      if (error) {
        return res.status(400).json({ error });
      }

      const client = await pool.connect();

      try {
        await client.query('BEGIN');

        const classId = req.params.id.toString();

        const result = await client.query(`
          UPDATE school_classes
          SET
            name = $1,
            section = $2,
            academic_year = $3,
            updated_at = NOW()
          WHERE id = $4
            AND deleted_at IS NULL
          RETURNING
            id,
            name,
            section,
            academic_year,
            created_at,
            updated_at
        `, [
          schoolClass.name,
          schoolClass.section,
          schoolClass.academic_year,
          classId
        ]);

        if (!result.rowCount) {
          await client.query('ROLLBACK');
          return res.status(404).json({
            error: 'Class not found'
          });
        }

        await logClassActivity(
          client,
          req.user!.id,
          'update',
          classId,
          {
            name: schoolClass.name,
            section: schoolClass.section,
            academic_year: schoolClass.academic_year
          }
        );

        await client.query('COMMIT');
        return res.json(result.rows[0]);
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    } catch (err: any) {
      if (err.code === '23505') {
        return res.status(409).json({
          error: 'This class, section and academic year combination already exists.'
        });
      }

      console.error('Update class error:', err);
      return res.status(500).json({
        error: 'Unable to update class'
      });
    }
  }
);

// ============================================
// MOVE CLASS TO RECYCLE BIN
// ============================================

router.delete(
  '/:id',
  requireAuth,
  requirePermission('classes.delete'),
  async (req: AuthRequest, res: Response) => {
    const client = await pool.connect();
    const classId = req.params.id.toString();

    try {
      await client.query('BEGIN');

      const classResult = await client.query(`
        SELECT id, name, section, academic_year
        FROM school_classes
        WHERE id = $1
          AND deleted_at IS NULL
        FOR UPDATE
      `, [classId]);

      if (!classResult.rowCount) {
        await client.query('ROLLBACK');
        return res.status(404).json({
          error: 'Class not found'
        });
      }

      const [students, timetable, assignments] = await Promise.all([
        client.query(`
          SELECT COUNT(*)::int AS count
          FROM students
          WHERE class_id = $1
            AND deleted_at IS NULL
        `, [classId]),

        client.query(`
          SELECT COUNT(*)::int AS count
          FROM timetable_entries
          WHERE class_id = $1
            AND deleted_at IS NULL
        `, [classId]),

        client.query(`
          SELECT COUNT(*)::int AS count
          FROM user_roles
          WHERE class_id = $1
        `, [classId])
      ]);

      const studentCount = students.rows[0].count;
      const timetableCount = timetable.rows[0].count;
      const assignmentCount = assignments.rows[0].count;

      if (studentCount > 0 || timetableCount > 0 || assignmentCount > 0) {
        await client.query('ROLLBACK');
        return res.status(409).json({
          error: 'This class cannot be deleted while records are assigned to it.',
          dependencies: {
            students: studentCount,
            timetable_entries: timetableCount,
            teacher_assignments: assignmentCount
          }
        });
      }

      await client.query(`
        UPDATE school_classes
        SET
          deleted_at = NOW(),
          deleted_by = $1,
          updated_at = NOW()
        WHERE id = $2
      `, [req.user!.id, classId]);

      await logClassActivity(
        client,
        req.user!.id,
        'delete',
        classId,
        {
          soft_delete: true,
          name: classResult.rows[0].name,
          section: classResult.rows[0].section,
          academic_year: classResult.rows[0].academic_year
        }
      );

      await client.query('COMMIT');
      return res.status(204).send();
    } catch (err) {
      await client.query('ROLLBACK');
      console.error('Delete class error:', err);
      return res.status(500).json({
        error: 'Unable to delete class'
      });
    } finally {
      client.release();
    }
  }
);

// ============================================
// RESTORE CLASS FROM RECYCLE BIN
// ============================================

router.post(
  '/:id/restore',
  requireAuth,
  requirePermission('classes.restore'),
  async (req: AuthRequest, res: Response) => {
    try {
      const client = await pool.connect();

      try {
        await client.query('BEGIN');

        const classId = req.params.id.toString();

        const result = await client.query(`
          UPDATE school_classes
          SET
            deleted_at = NULL,
            deleted_by = NULL,
            updated_at = NOW()
          WHERE id = $1
            AND deleted_at IS NOT NULL
          RETURNING
            id,
            name,
            section,
            academic_year,
            created_at,
            updated_at
        `, [classId]);

        if (!result.rowCount) {
          await client.query('ROLLBACK');
          return res.status(404).json({
            error: 'Deleted class not found'
          });
        }

        await logClassActivity(
          client,
          req.user!.id,
          'restore',
          classId,
          {
            restored: true,
            name: result.rows[0].name,
            section: result.rows[0].section,
            academic_year: result.rows[0].academic_year
          }
        );

        await client.query('COMMIT');
        return res.json(result.rows[0]);
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    } catch (err: any) {
      if (err.code === '23505') {
        return res.status(409).json({
          error: 'Cannot restore this class because the same class combination already exists.'
        });
      }

      console.error('Restore class error:', err);
      return res.status(500).json({
        error: 'Unable to restore class'
      });
    }
  }
);

export default router;