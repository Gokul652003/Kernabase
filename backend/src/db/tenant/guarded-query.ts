import type { Socket } from 'net';
import { PoolClient, Query, QueryResult, QueryResultRow, ResultBuilder } from 'pg';
import { ApplicationError } from '@/common/errors/application.error';

export interface QueryLimits {
  /** Longest a single call may run, whatever the session's own statement_timeout says. */
  timeoutMs: number;
  /** Most bytes PostgreSQL may send in reply. */
  maxBytes: number;
  maxRows?: number | undefined;
}

/**
 * Runs a query under limits the SQL itself cannot lift.
 *
 * `statement_timeout` is only a session default: any query, or any function, trigger or
 * view it touches, can turn it off. And `pg` collects a whole result before returning it,
 * so checking the size afterwards is too late. Both limits are therefore applied here, on
 * this side of the connection.
 *
 * Bytes are counted on the socket rather than per row, because `pg` only reports a row
 * once all of it is in memory, and a single value can be up to 1 GB.
 *
 * When a limit is hit the socket is destroyed, so the caller must discard the client.
 * `onAbort` must stop the server side: PostgreSQL does not notice a closed socket while it
 * is busy computing.
 */
export function runGuarded<T extends QueryResultRow>(
  client: PoolClient,
  text: string,
  params: unknown[] | undefined,
  limits: QueryLimits,
  onAbort: () => void,
): Promise<QueryResult<T>> {
  // Not in pg's typings, but it is how pg itself reaches the socket.
  const socket = (client as unknown as { connection: { stream: Socket } }).connection.stream;

  return new Promise((resolve, reject) => {
    let settled = false;
    let bytes = 0;
    let rows = 0;

    const settle = (finish: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.off('data', countBytes);
      finish();
    };
    const abort = (error: ApplicationError) => settle(() => {
      onAbort();
      socket.destroy();
      reject(error);
    });
    const countBytes = (chunk: Buffer) => {
      bytes += chunk.length;
      if (bytes > limits.maxBytes) {
        abort(ApplicationError.payloadTooLarge('Query returned too much data; select fewer rows or columns'));
      }
    };
    const timer = setTimeout(() => {
      abort(ApplicationError.badRequest('Query exceeded the time limit and was stopped'));
    }, limits.timeoutMs);

    socket.on('data', countBytes);

    // Listening for 'row' makes pg hand rows over one by one instead of collecting them.
    const query = new Query<T>({ text, ...(params ? { values: params } : {}) });
    query.on('row', (row: T, result?: ResultBuilder<T>) => {
      if (settled) return;
      rows += 1;
      if (limits.maxRows !== undefined && rows > limits.maxRows) {
        abort(ApplicationError.payloadTooLarge(`Query returned more than ${limits.maxRows} rows; add a LIMIT clause`));
        return;
      }
      result?.addRow(row);
    });
    query.on('error', (error: Error) => settle(() => reject(error)));
    // A script of several statements yields one result each; like psql, report the last.
    query.on('end', (result: QueryResult<T> | QueryResult<T>[]) => settle(() => {
      resolve(Array.isArray(result) ? result[result.length - 1]! : result);
    }));
    client.query(query);
  });
}
