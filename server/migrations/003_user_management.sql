-- Safe on a new database and on one where this was already applied by hand.
-- Remove duplicate role assignments left behind by earlier seed runs.
DELETE FROM user_roles a USING user_roles b
 WHERE a.ctid > b.ctid AND a.user_id=b.user_id AND a.role_id=b.role_id
   AND a.class_id IS NOT DISTINCT FROM b.class_id
   AND a.subject_id IS NOT DISTINCT FROM b.subject_id;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='fk_user_roles_class') THEN
    ALTER TABLE user_roles ADD CONSTRAINT fk_user_roles_class
      FOREIGN KEY (class_id) REFERENCES school_classes(id) ON DELETE RESTRICT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='fk_user_roles_subject') THEN
    ALTER TABLE user_roles ADD CONSTRAINT fk_user_roles_subject
      FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE RESTRICT;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_user_roles_assignment ON user_roles (
  user_id, role_id,
  COALESCE(class_id, '00000000-0000-0000-0000-000000000000'::uuid),
  COALESCE(subject_id, '00000000-0000-0000-0000-000000000000'::uuid));
CREATE INDEX IF NOT EXISTS idx_user_roles_active ON user_roles(user_id, expires_on);
CREATE INDEX IF NOT EXISTS idx_user_roles_role ON user_roles(role_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_teachers_user_id ON teachers(user_id) WHERE user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_users_active ON users(is_active) WHERE deleted_at IS NULL;
