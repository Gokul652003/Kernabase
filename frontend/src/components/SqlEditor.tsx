import { useMemo, useState } from 'react';
import CodeMirror from '@uiw/react-codemirror';
import { PostgreSQL, sql } from '@codemirror/lang-sql';
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { Prec } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { tags } from '@lezer/highlight';
import { History, Play } from 'lucide-react';
import { api } from '../lib/api';
import { clearHistory, deleteSaved, loadQueries, recordRun, saveQuery, starterQuery } from '../lib/queries';
import { QueryLibraryPanel } from './QueryLibraryPanel';
import { TableSkeleton } from './Skeleton';
import type { SqlResult, TableInfo } from '../types';

// Colours come from the page's own variables, so both themes stay legible.
const THEME_SPEC = {
  '&': { backgroundColor: 'var(--color-surface)', color: 'var(--color-text)', height: '160px', fontSize: '13px' },
  '.cm-content': { caretColor: 'var(--color-accent)', fontFamily: 'var(--font-mono)' },
  '.cm-cursor': { borderLeftColor: 'var(--color-accent)' },
  '.cm-gutters': { backgroundColor: 'var(--color-surface)', color: 'var(--color-text-subtle)', border: 'none' },
  '.cm-activeLine, .cm-activeLineGutter': { backgroundColor: 'var(--color-overlay-2)' },
};
const darkEditorTheme = EditorView.theme(THEME_SPEC, { dark: true });
const lightEditorTheme = EditorView.theme(THEME_SPEC, { dark: false });

const sqlColours = syntaxHighlighting(
  HighlightStyle.define([
    { tag: [tags.keyword, tags.operatorKeyword], color: 'var(--color-violet)' },
    { tag: [tags.string, tags.special(tags.string)], color: 'var(--color-accent)' },
    { tag: [tags.number, tags.bool, tags.null], color: 'var(--color-warn)' },
    { tag: [tags.typeName, tags.standard(tags.name)], color: 'var(--color-info)' },
    { tag: tags.comment, color: 'var(--color-text-subtle)', fontStyle: 'italic' },
  ]),
);

// Stops the default binding, which would insert a blank line; the wrapper below runs the query.
const runKey = Prec.highest(keymap.of([{ key: 'Mod-Enter', run: () => true }]));

function formatCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

interface SqlEditorProps {
  onSchemaChange: () => void;
  theme: 'light' | 'dark';
  projectId: string;
  schema: string;
  tables: TableInfo[];
  currentTable: string | null;
}

export function SqlEditor({ onSchemaChange, theme, projectId, schema, tables, currentTable }: SqlEditorProps) {
  // Null until the user types, so the starter query can follow the table list as it loads.
  const [edited, setEdited] = useState<string | null>(null);
  const query = edited ?? starterQuery(schema, currentTable ?? tables[0]?.name ?? null);
  const [library, setLibrary] = useState(() => loadQueries(projectId));
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [result, setResult] = useState<SqlResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);

  async function run() {
    if (!query.trim() || running) return;
    setEdited(query);
    setLibrary(recordRun(projectId, query));
    setRunning(true);
    setError(null);
    try {
      const res = await api.runSql(projectId, query);
      setResult(res);
      onSchemaChange();
    } catch (err) {
      setResult(null);
      setError((err as Error).message);
    } finally {
      setRunning(false);
    }
  }

  const extensions = useMemo(
    () => [
      sql({ dialect: PostgreSQL, schema: { [schema]: tables.map((t) => t.name) }, defaultSchema: schema }),
      sqlColours,
      runKey,
    ],
    [schema, tables],
  );

  return (
    <div className="flex flex-1 flex-col gap-3 overflow-hidden p-3 md:p-4">
      <div className="overflow-hidden rounded-lg border border-border">
        <CodeMirror
          value={query}
          height="160px"
          theme={theme === 'dark' ? darkEditorTheme : lightEditorTheme}
          extensions={extensions}
          onChange={(value) => setEdited(value)}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') void run();
          }}
        />
      </div>

      <div className="flex items-center gap-3">
        <button
          onClick={run}
          disabled={running}
          className="flex items-center gap-1.5 rounded-md bg-accent px-3 py-1.5 text-xs font-medium text-accent-fg shadow-sm transition hover:brightness-110 disabled:opacity-50"
        >
          <Play size={14} /> {running ? 'Running…' : 'Run'}
        </button>
        <span className="hidden text-xs text-text-subtle md:inline">⌘/Ctrl + Enter to run</span>
        {result && <span className="font-mono text-xs text-text-subtle">{result.rowCount} row(s)</span>}
        <button
          onClick={() => setLibraryOpen(true)}
          className="ml-auto flex items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-xs text-text-dim transition hover:bg-overlay-3 hover:text-text"
        >
          <History size={14} /> Saved and recent
        </button>
      </div>

      {error && (
        <p className="rounded-md border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p>
      )}

      <div className="flex-1 overflow-auto rounded-lg border border-border">
        {running ? (
          <div className="p-3">
            <TableSkeleton columns={4} rows={6} />
          </div>
        ) : result && result.fields.length > 0 ? (
          <table className="w-full border-collapse text-sm">
            <thead className="sticky top-0 bg-bg/95 backdrop-blur-md">
              <tr>
                {result.fields.map((f) => (
                  <th
                    key={f}
                    className="border-b border-border px-3 py-2 text-left text-xs font-medium text-text-dim"
                  >
                    {f}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {result.rows.map((row, i) => (
                <tr key={i} className="hover:bg-overlay-1">
                  {result.fields.map((f) => (
                    <td key={f} className="max-w-[280px] truncate border-b border-border px-3 py-1.5">
                      {row[f] === null ? (
                        <span className="font-mono text-xs text-text-subtle">NULL</span>
                      ) : (
                        formatCell(row[f])
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <div className="flex h-full items-center justify-center text-sm text-text-dim">
            {result ? 'Query executed successfully. No rows returned.' : 'Results will appear here.'}
          </div>
        )}
      </div>

      {libraryOpen && (
        <QueryLibraryPanel
          library={library}
          currentQuery={query}
          onUse={(text) => {
            setEdited(text);
            setLibraryOpen(false);
          }}
          onSave={(name) => setLibrary(saveQuery(projectId, name, query))}
          onDelete={(name) => setLibrary(deleteSaved(projectId, name))}
          onClearHistory={() => setLibrary(clearHistory(projectId))}
          onClose={() => setLibraryOpen(false)}
        />
      )}
    </div>
  );
}
