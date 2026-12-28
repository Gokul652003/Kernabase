import { Inject, Injectable, Logger } from '@nestjs/common';
import { Client, PoolClient, QueryResult, QueryResultRow } from 'pg';
import { ApplicationError } from '@/common/errors/application.error';
import { AppConfig } from '@/config/app-config.service';
import { ConnectionRegistry } from '@/db/tenant/connection-registry.service';
import {
  PROJECT_CONNECTION_READER, ProjectConnectionInfo, ProjectConnectionReader, ProjectDatabase,
} from '@/db/tenant/database.ports';
import { runGuarded } from '@/db/tenant/guarded-query';
import { getTenantContext, type TenantConnection } from '@/db/tenant/tenant-context';
import { quoteIdentifier } from '@/db/sql.util';

type GuardedRun = <T extends QueryResultRow = QueryResultRow>(
  text: string, params?: unknown[], maxRows?: number,
) => Promise<QueryResult<T>>;

// Lets PostgreSQL's own statement_timeout fire first: its error is more precise, and it
// leaves the connection usable.
const TIMEOUT_GRACE_MS = 2000;

/**
 * Routes queries to the tenant database of the project in the current request.
 *
 * A singleton: the per-request state (which project, which user, the resolved pool)
 * lives in AsyncLocalStorage rather than in the provider, so nothing downstream of
 * this service has to become request-scoped.
 */
@Injectable()
export class TenantDatabaseService implements ProjectDatabase {
  private readonly logger = new Logger(TenantDatabaseService.name);

  constructor(
    private readonly registry: ConnectionRegistry,
    @Inject(PROJECT_CONNECTION_READER) private readonly projects: ProjectConnectionReader,
    private readonly config: AppConfig,
  ) {}

  private resolveConnection(): Promise<TenantConnection> {
    const context = getTenantContext();
    if (!context) {
      throw new Error('Tenant database used outside a request scope');
    }
    if (!context.connectionPromise) {
      context.connectionPromise = this.openConnection();
    }
    return context.connectionPromise;
  }

  private async openConnection(): Promise<TenantConnection> {
    const context = getTenantContext();
    const projectId = context?.request.params?.['projectId'];
    if (!projectId) {
      throw ApplicationError.badRequest('This endpoint must be called under a project route');
    }
    const info = await this.projects.getConnectionInfo(projectId, context?.request.user?.userId);
    return { pool: this.registry.getProjectPool(info), info };
  }

  async query<T extends QueryResultRow = QueryResultRow>(text: string, params?: unknown[]): Promise<QueryResult<T>> {
    return this.withClient((run) => run<T>(text, params));
  }

  async runScript(text: string, maxRows: number): Promise<QueryResult> {
    return this.withClient((run) => run(text, undefined, maxRows), { discard: true });
  }

  quoteIdent(name: string): string {
    return quoteIdentifier(name);
  }

  async transaction<T>(work: (tx: Pick<ProjectDatabase, 'query' | 'quoteIdent'>) => Promise<T>): Promise<T> {
    return this.withClient(async (run) => {
      await run('BEGIN');
      try {
        const result = await work({ query: (text, params) => run(text, params), quoteIdent: (name: string) => quoteIdentifier(name) });
        await run('COMMIT');
        return result;
      } catch (error) {
        await run('ROLLBACK').catch(() => {});
        throw error;
      }
    });
  }

  /** Lends out one connection whose every query is time- and size-limited. */
  private async withClient<T>(work: (run: GuardedRun) => Promise<T>, options?: { discard: boolean }): Promise<T> {
    const connection = await this.resolveConnection();
    const { pool } = connection;
    const client = await pool.connect();
    let broken = false;
    // A checked-out client has no 'error' listener of its own, and an unhandled one would
    // end the process.
    const onError = () => { broken = true; };
    client.on('error', onError);

    const run: GuardedRun = <R extends QueryResultRow>(text: string, params?: unknown[], maxRows?: number) => {
      if (broken) return Promise.reject(new Error('The database connection was closed'));
      return runGuarded<R>(client, text, params, {
        timeoutMs: this.config.tenantStatementTimeoutMs + TIMEOUT_GRACE_MS,
        // The wire format can be somewhat larger than the JSON it becomes.
        maxBytes: this.config.sqlMaxResponseBytes * 2,
        maxRows,
      }, () => { void this.terminate(connection, client); }).catch((error: unknown) => {
        // Only a limit raises these here, and it has already destroyed the socket.
        if (error instanceof ApplicationError) broken = true;
        throw error;
      });
    };

    try {
      return await work(run);
    } finally {
      const discard = broken || options?.discard === true;
      if (!discard) client.off('error', onError);
      client.release(discard);
    }
  }

  /**
   * Ends a backend from a second connection. Terminate rather than cancel, because a
   * query can catch a cancellation and carry on.
   */
  private async terminate({ pool, info }: TenantConnection, client: PoolClient): Promise<void> {
    const { processID } = client as unknown as { processID: number };
    if (info.isManaged && await this.terminateAsAdmin(info, processID)) return;

    const killer = new Client(pool.options);
    killer.on('error', () => {});
    try {
      await killer.connect();
      await killer.query('SELECT pg_terminate_backend($1)', [processID]);
    } catch (error) {
      this.logger.error(`Could not stop overrunning query (pid ${processID}): ${(error as Error).message}`);
    } finally {
      await killer.end().catch(() => {});
    }
  }

  /**
   * Ends a managed project's backend through the control-plane connection, because the
   * project's own login may no longer work: its owner can change the password from SQL.
   *
   * Never used for a connected project. Its process ids belong to another server, where
   * the same number here would be someone else's session. Matching on database and role
   * guards against that, and against an id reused since.
   */
  private async terminateAsAdmin(info: ProjectConnectionInfo, processID: number): Promise<boolean> {
    try {
      const { rows } = await this.registry.getControlPlanePool().query<{ stopped: boolean }>(
        `SELECT pg_terminate_backend(pid) AS stopped FROM pg_stat_activity
         WHERE pid = $1 AND datname = $2 AND usename = $3`,
        [processID, info.database, info.dbUser],
      );
      return rows[0]?.stopped === true;
    } catch (error) {
      this.logger.warn(`Admin connection could not stop pid ${processID}: ${(error as Error).message}`);
      return false;
    }
  }
}
