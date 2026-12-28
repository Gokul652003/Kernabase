/**
 * Closes the databases every PostgreSQL server shares to tenant roles.
 *
 * PUBLIC may connect to these by default. Nothing in them is readable by a tenant, but
 * the studio's table names are, and a session held open on `template1` makes every
 * CREATE DATABASE fail, which stops all users from creating projects.
 *
 * Owners and superusers keep access. If this role is neither, PostgreSQL only warns and
 * changes nothing, so DEPLOY.md lists the same statements for an administrator to run.
 */
export const revokePublicSharedConnectMigration = `
  DO $$
  DECLARE
    target name;
  BEGIN
    FOR target IN
      SELECT datname FROM pg_database WHERE datname IN (current_database(), 'postgres', 'template1')
    LOOP
      BEGIN
        EXECUTE format('REVOKE CONNECT ON DATABASE %I FROM PUBLIC', target);
      EXCEPTION WHEN OTHERS THEN
        RAISE WARNING 'Could not revoke PUBLIC CONNECT on %: %', target, SQLERRM;
      END;
    END LOOP;
  END $$;
`;
