ALTER TABLE students
  ADD COLUMN IF NOT EXISTS roll_no VARCHAR(30),
  ADD COLUMN IF NOT EXISTS gender VARCHAR(30),
  ADD COLUMN IF NOT EXISTS address TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS uq_students_class_roll
  ON students(class_id, lower(roll_no)) WHERE deleted_at IS NULL AND roll_no IS NOT NULL;

CREATE TABLE IF NOT EXISTS exams (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(80) NOT NULL UNIQUE,
  max_marks NUMERIC(6,2) NOT NULL CHECK (max_marks > 0),
  sort_order INT NOT NULL DEFAULT 0,
  deleted_at TIMESTAMPTZ,
  deleted_by UUID REFERENCES users(id)
);
INSERT INTO exams(name,max_marks,sort_order) VALUES
  ('CT 1',25,1),('Semester 1',100,2),('CT 2',25,3),('Semester 2',100,4)
ON CONFLICT (name) DO NOTHING;

-- class_id records the class the student was in when the marks were entered.
CREATE TABLE IF NOT EXISTS marks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id UUID NOT NULL REFERENCES students(id),
  class_id UUID NOT NULL REFERENCES school_classes(id),
  subject_id UUID NOT NULL REFERENCES subjects(id),
  exam_id UUID NOT NULL REFERENCES exams(id),
  score NUMERIC(6,2) NOT NULL CHECK (score >= 0),
  max_marks NUMERIC(6,2) NOT NULL CHECK (max_marks > 0),
  entered_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ,
  deleted_by UUID REFERENCES users(id),
  CHECK (score <= max_marks)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_marks_active
  ON marks(student_id, class_id, subject_id, exam_id) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS attendance (
  student_id UUID NOT NULL REFERENCES students(id),
  class_id UUID NOT NULL REFERENCES school_classes(id),
  day DATE NOT NULL,
  status VARCHAR(10) NOT NULL CHECK (status IN ('Present','Absent','Late','Leave')),
  marked_by UUID REFERENCES users(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (student_id, day)
);

CREATE TABLE IF NOT EXISTS school_settings (
  id BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (id),
  school_name VARCHAR(160) NOT NULL DEFAULT 'My School',
  academic_year VARCHAR(20) NOT NULL DEFAULT '2026-27',
  modules JSONB NOT NULL DEFAULT '{"marks":true,"attendance":false,"timetable":true}'::jsonb
);
INSERT INTO school_settings(id) VALUES (TRUE) ON CONFLICT DO NOTHING;

INSERT INTO role_permissions(role_id, permission_key)
SELECT r.id, p.k FROM roles r JOIN (VALUES
 ('Class Teacher','classes.view'),('Class Teacher','subjects.view'),('Class Teacher','teachers.view'),
 ('Class Teacher','timetable.view'),('Class Teacher','marks.delete'),('Class Teacher','marks.restore'),
 ('Class Teacher','attendance.view'),('Class Teacher','attendance.mark'),
 ('Subject Teacher','classes.view'),('Subject Teacher','subjects.view'),('Subject Teacher','teachers.view'),
 ('Subject Teacher','timetable.view'),('Subject Teacher','attendance.view'),
 ('Viewer','classes.view'),('Viewer','subjects.view'),('Viewer','timetable.view'),('Viewer','marks.view')
) AS p(role_name,k) ON p.role_name=r.name
ON CONFLICT DO NOTHING;
