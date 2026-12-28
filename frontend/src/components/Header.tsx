import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, Database, LogOut, PanelLeft, Settings } from 'lucide-react';
import { api } from '../lib/api';
import type { ThemePreference } from '../lib/theme';
import { SchemaSwitcher } from './SchemaSwitcher';
import { ThemeSwitcher } from './ThemeSwitcher';

type ConnectionState = 'checking' | 'connected' | 'disconnected';

interface HeaderProps {
  projectId: string;
  projectName: string;
  userEmail?: string;
  onLogout: () => void;
  schemas: string[];
  currentSchema: string;
  onSelectSchema: (schema: string) => void;
  onNewSchema: () => void;
  onRefreshSchemas: () => void;
  schemasLoading?: boolean;
  themePreference: ThemePreference;
  resolvedTheme: 'light' | 'dark';
  onThemeChange: (pref: ThemePreference) => void;
  /** Opens the table list, which is a drawer on small screens. */
  onShowTables: () => void;
}

export function Header({
  projectId,
  projectName,
  userEmail,
  onLogout,
  schemas,
  currentSchema,
  onSelectSchema,
  onNewSchema,
  onRefreshSchemas,
  schemasLoading,
  themePreference,
  resolvedTheme,
  onThemeChange,
  onShowTables,
}: HeaderProps) {
  const [status, setStatus] = useState<ConnectionState>('checking');
  const [latencyMs, setLatencyMs] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function check() {
      const start = performance.now();
      try {
        const res = await api.health();
        if (!cancelled) {
          setStatus(res.ok ? 'connected' : 'disconnected');
          setLatencyMs(res.ok ? Math.round(performance.now() - start) : null);
        }
      } catch {
        if (!cancelled) {
          setStatus('disconnected');
          setLatencyMs(null);
        }
      }
    }

    check();
    const id = setInterval(check, 15000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, []);

  return (
    <header className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-border bg-bg px-2 md:px-5">
      <div className="flex min-w-0 items-center gap-1.5 md:gap-2.5">
        <button
          onClick={onShowTables}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-text-dim transition-colors hover:bg-overlay-3 hover:text-text md:hidden"
          title="Show tables"
          aria-label="Show tables"
        >
          <PanelLeft size={18} />
        </button>
        <Link
          to="/dashboard"
          className="flex shrink-0 items-center gap-1 rounded-md px-1.5 py-1 text-text-subtle transition-colors hover:bg-overlay-3 hover:text-text"
          title="Back to dashboard"
        >
          <ChevronLeft size={14} />
          <Database size={16} className="hidden text-accent sm:block" />
        </Link>
        <span className="truncate text-sm font-medium tracking-tight text-text">{projectName}</span>
        <div className="hidden h-4 w-px shrink-0 bg-border md:block" />
        <SchemaSwitcher
          schemas={schemas}
          currentSchema={currentSchema}
          onSelect={onSelectSchema}
          onNewSchema={onNewSchema}
          onRefresh={onRefreshSchemas}
          loading={schemasLoading}
        />
      </div>
      <div className="flex shrink-0 items-center gap-1 md:gap-3">
        <div
          className="flex items-center gap-1.5 px-1 font-mono text-[11px] text-text-dim"
          title={status === 'connected' ? 'Connected' : status === 'disconnected' ? 'Disconnected' : 'Connecting…'}
        >
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              status === 'connected'
                ? 'bg-accent shadow-[0_0_8px_var(--color-accent-glow)]'
                : status === 'disconnected'
                  ? 'bg-danger'
                  : 'bg-text-subtle'
            }`}
          />
          {status === 'connected' && (
            <span className="sr-only md:not-sr-only">
              Connected{latencyMs !== null && <span className="text-text-subtle"> · {latencyMs}ms</span>}
            </span>
          )}
          {status === 'disconnected' && <span className="sr-only md:not-sr-only">Disconnected — check backend &amp; Postgres</span>}
          {status === 'checking' && <span className="sr-only md:not-sr-only">Connecting…</span>}
        </div>
        <div className="hidden h-4 w-px bg-border md:block" />
        <ThemeSwitcher preference={themePreference} resolvedTheme={resolvedTheme} onChange={onThemeChange} />
        <div className="hidden h-4 w-px bg-border md:block" />
        <Link
          to={`/projects/${projectId}/settings`}
          className="flex h-9 w-9 items-center justify-center rounded-md text-text-subtle md:h-7 md:w-7 transition-colors hover:bg-overlay-3 hover:text-text"
          title="Project settings"
        >
          <Settings size={15} />
        </Link>
        <div className="hidden h-4 w-px bg-border md:block" />
        <Link to="/account" title="Account" className="hidden text-xs text-text-subtle hover:text-text lg:inline">
          {userEmail}
        </Link>
        <button
          onClick={onLogout}
          className="flex h-9 w-9 items-center justify-center rounded-md text-text-subtle md:h-7 md:w-7 transition-colors hover:bg-overlay-3 hover:text-text"
          title="Log out"
        >
          <LogOut size={15} />
        </button>
      </div>
    </header>
  );
}
