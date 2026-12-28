import { useState, type FormEvent } from 'react';
import { Trash2 } from 'lucide-react';
import { SidePanel } from './SidePanel';
import type { QueryLibrary } from '../lib/queries';

interface QueryLibraryPanelProps {
  library: QueryLibrary;
  currentQuery: string;
  onUse: (sql: string) => void;
  onSave: (name: string) => void;
  onDelete: (name: string) => void;
  onClearHistory: () => void;
  onClose: () => void;
}

const ENTRY = 'block w-full rounded-md border border-border px-3 py-2 text-left transition-colors hover:bg-overlay-3';
const SQL_PREVIEW = 'line-clamp-3 whitespace-pre-wrap break-words font-mono text-xs text-text-dim';

export function QueryLibraryPanel({
  library,
  currentQuery,
  onUse,
  onSave,
  onDelete,
  onClearHistory,
  onClose,
}: QueryLibraryPanelProps) {
  const [name, setName] = useState('');
  const canSave = name.trim() !== '' && currentQuery.trim() !== '';
  const replaces = library.saved.some((q) => q.name === name.trim());

  function handleSave(e: FormEvent) {
    e.preventDefault();
    if (!canSave) return;
    onSave(name.trim());
    setName('');
  }

  return (
    <SidePanel title="Queries" onClose={onClose}>
      <form onSubmit={handleSave} className="mb-6">
        <label htmlFor="query-name" className="mb-1 block text-xs text-text-dim">
          Save the query in the editor as
        </label>
        <div className="flex gap-2">
          <input
            id="query-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="min-w-0 flex-1 rounded-md border border-border-strong bg-bg px-3 py-2 text-sm text-text outline-none focus:border-accent"
          />
          <button
            type="submit"
            disabled={!canSave}
            className="rounded-md bg-accent px-3 py-2 text-xs font-medium text-accent-fg transition hover:brightness-110 disabled:opacity-50"
          >
            {replaces ? 'Replace' : 'Save'}
          </button>
        </div>
      </form>

      <h4 className="mb-2 text-sm font-medium text-text">Saved</h4>
      {library.saved.length === 0 && <p className="text-xs text-text-dim">Name a query above to keep it here.</p>}
      <ul className="flex flex-col gap-2">
        {library.saved.map((q) => (
          <li key={q.name} className="flex items-start gap-1">
            <button onClick={() => onUse(q.sql)} className={`${ENTRY} min-w-0 flex-1`}>
              <span className="mb-1 block truncate text-sm text-text">{q.name}</span>
              <span className={SQL_PREVIEW}>{q.sql}</span>
            </button>
            <button
              onClick={() => onDelete(q.name)}
              aria-label={`Delete saved query ${q.name}`}
              title="Delete saved query"
              className="rounded p-2 text-text-subtle hover:bg-danger/10 hover:text-danger"
            >
              <Trash2 size={14} />
            </button>
          </li>
        ))}
      </ul>

      <div className="mb-2 mt-7 flex items-center justify-between">
        <h4 className="text-sm font-medium text-text">Recently run</h4>
        {library.history.length > 0 && (
          <button onClick={onClearHistory} className="text-xs text-text-dim hover:text-text">
            Clear
          </button>
        )}
      </div>
      {library.history.length === 0 && <p className="text-xs text-text-dim">Queries you run will be listed here.</p>}
      <ul className="flex flex-col gap-2">
        {library.history.map((query) => (
          <li key={query}>
            <button onClick={() => onUse(query)} className={ENTRY}>
              <span className={SQL_PREVIEW}>{query}</span>
            </button>
          </li>
        ))}
      </ul>
      <p className="mt-6 text-xs text-text-subtle">Queries are stored in this browser only.</p>
    </SidePanel>
  );
}
