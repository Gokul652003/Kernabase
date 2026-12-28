import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Plug, Plus, Table2, TerminalSquare } from 'lucide-react';
import { api } from '../lib/api';
import { formatBytes, formatRowCount } from '../lib/format';
import { Skeleton } from './Skeleton';
import type { DatabaseOverview, TableInfo } from '../types';

interface ProjectOverviewProps {
  projectId: string;
  projectName: string;
  /** Reloads the overview whenever the table list does. */
  tables: TableInfo[];
  tablesLoading: boolean;
  onSelectTable: (name: string, schema: string) => void;
  onNewTable: () => void;
  onOpenSql: () => void;
}

const ACTION =
  'flex items-center gap-2 rounded-md border border-border px-3 py-2 text-xs text-text-dim transition-colors hover:bg-overlay-3 hover:text-text';

export function ProjectOverview({
  projectId,
  projectName,
  tables,
  tablesLoading,
  onSelectTable,
  onNewTable,
  onOpenSql,
}: ProjectOverviewProps) {
  const [overview, setOverview] = useState<DatabaseOverview | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (tablesLoading) return;
    let cancelled = false;
    api
      .getOverview(projectId)
      .then((next) => {
        if (cancelled) return;
        setOverview(next);
        setError(null);
      })
      .catch((err: Error) => {
        if (!cancelled) setError(err.message);
      });
    return () => {
      cancelled = true;
    };
  }, [projectId, tables, tablesLoading]);

  let body: ReactNode;
  if (error) {
    body = <p className="text-sm text-danger">Could not load table sizes: {error}</p>;
  } else if (!overview) {
    body = (
      <div role="status" aria-label="Loading overview" className="flex flex-col gap-3">
        {Array.from({ length: 5 }).map((_, i) => (
          <Skeleton key={i} className="h-9 w-full" />
        ))}
      </div>
    );
  } else if (overview.tableCount === 0) {
    body = (
      <p className="rounded-lg border border-dashed border-border-strong px-5 py-10 text-center text-sm text-text-dim">
        This database has no tables. Create one here, or run your own CREATE TABLE in the SQL editor.
      </p>
    );
  } else {
    const largest = Math.max(...overview.tables.map((t) => t.bytes), 1);
    body = (
      <>
        <h3 className="mb-2 text-sm font-medium text-text">
          {overview.tableCount > overview.tables.length ? `Largest ${overview.tables.length} tables` : 'Tables by size'}
        </h3>
        <ul className="divide-y divide-border border-y border-border">
          {overview.tables.map((t) => (
            <li key={`${t.schema}.${t.name}`}>
              <button
                onClick={() => onSelectTable(t.name, t.schema)}
                className="grid w-full grid-cols-[minmax(0,1fr)_6.5rem] items-center gap-x-4 gap-y-1.5 px-2 py-3 text-left transition-colors hover:bg-overlay-2 sm:grid-cols-[minmax(0,1fr)_9rem_8rem_5rem]"
              >
                <span className="flex min-w-0 items-center gap-2 text-sm text-text">
                  <Table2 size={14} className="shrink-0 text-text-subtle" />
                  <span className="truncate">
                    {t.schema !== 'public' && <span className="text-text-subtle">{t.schema}.</span>}
                    {t.name}
                  </span>
                </span>
                <span className="text-right text-xs tabular-nums text-text-dim">{formatRowCount(t.estimatedRows)}</span>
                <span aria-hidden className="h-1.5 rounded-full bg-overlay-4">
                  <span
                    className="block h-full min-w-1 rounded-full bg-accent"
                    style={{ width: `${(t.bytes / largest) * 100}%` }}
                  />
                </span>
                <span className="text-right text-xs tabular-nums text-text-dim">{formatBytes(t.bytes)}</span>
              </button>
            </li>
          ))}
        </ul>
      </>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto px-4 py-6 md:px-8 md:py-10">
      <div className="mx-auto max-w-3xl">
        <h2 className="truncate text-xl font-medium tracking-tight text-text">{projectName}</h2>
        <p className="mt-1 h-5 text-sm text-text-dim">
          {overview &&
            `${overview.tableCount} ${overview.tableCount === 1 ? 'table' : 'tables'}, ${formatBytes(overview.databaseBytes)} on disk`}
        </p>
        <div className="mb-8 mt-5 flex flex-wrap gap-2">
          <button onClick={onNewTable} className={ACTION}>
            <Plus size={14} /> New table
          </button>
          <button onClick={onOpenSql} className={ACTION}>
            <TerminalSquare size={14} /> Write SQL
          </button>
          <Link to={`/projects/${projectId}/mcp`} className={ACTION}>
            <Plug size={14} /> Connect an AI tool
          </Link>
        </div>
        {body}
      </div>
    </div>
  );
}
