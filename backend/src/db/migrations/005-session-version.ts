/**
 * Lets issued login tokens be cancelled. A token carries the version it was issued under
 * and stops working once the user's moves on. The default matches tokens issued before
 * this existed, so upgrading signs nobody out.
 */
export const sessionVersionMigration = `
  ALTER TABLE _studio.users ADD COLUMN IF NOT EXISTS session_version integer NOT NULL DEFAULT 0;
`;
