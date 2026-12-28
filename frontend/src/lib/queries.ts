/**
 * SQL the user has run or saved, kept in this browser only.
 *
 * Nothing here is sent to the server, so it does not follow the user to another device.
 */
export interface SavedQuery {
  name: string;
  sql: string;
}

export interface QueryLibrary {
  history: string[];
  saved: SavedQuery[];
}

const HISTORY_LIMIT = 30;

const keyFor = (projectId: string) => `kernabase-queries:${projectId}`;

function isSaved(item: unknown): item is SavedQuery {
  const query = item as SavedQuery | null;
  return typeof query?.name === 'string' && typeof query.sql === 'string';
}

export function loadQueries(projectId: string): QueryLibrary {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(keyFor(projectId)) ?? '{}') as Partial<QueryLibrary>;
    return {
      history: Array.isArray(parsed.history) ? parsed.history.filter((item) => typeof item === 'string') : [],
      saved: Array.isArray(parsed.saved) ? parsed.saved.filter(isSaved) : [],
    };
  } catch {
    return { history: [], saved: [] };
  }
}

function update(projectId: string, change: (library: QueryLibrary) => Partial<QueryLibrary>): QueryLibrary {
  const current = loadQueries(projectId);
  const next = { ...current, ...change(current) };
  try {
    window.localStorage.setItem(keyFor(projectId), JSON.stringify(next));
  } catch {
    // Storage full or unavailable: the list still works until the page is reloaded.
  }
  return next;
}

export function recordRun(projectId: string, sql: string): QueryLibrary {
  const text = sql.trim();
  return update(projectId, ({ history }) => ({
    history: [text, ...history.filter((item) => item !== text)].slice(0, HISTORY_LIMIT),
  }));
}

export function clearHistory(projectId: string): QueryLibrary {
  return update(projectId, () => ({ history: [] }));
}

export function saveQuery(projectId: string, name: string, sql: string): QueryLibrary {
  return update(projectId, ({ saved }) => ({
    saved: [...saved.filter((item) => item.name !== name), { name, sql: sql.trim() }]
      .sort((a, b) => a.name.localeCompare(b.name)),
  }));
}

export function deleteSaved(projectId: string, name: string): QueryLibrary {
  return update(projectId, ({ saved }) => ({ saved: saved.filter((item) => item.name !== name) }));
}

/** PostgreSQL's reserved words, which cannot name a table unless quoted. */
const RESERVED = new Set(
  ('all analyse analyze and any array as asc asymmetric authorization binary both case cast check collate collation '
    + 'column concurrently constraint create cross current_catalog current_date current_role current_schema current_time '
    + 'current_timestamp current_user default deferrable desc distinct do else end except false fetch for foreign freeze '
    + 'from full grant group having ilike in initially inner intersect into is isnull join lateral leading left like limit '
    + 'localtime localtimestamp natural not notnull null offset on only or order outer overlaps placing primary references '
    + 'returning right select session_user similar some symmetric system_user table tablesample then to trailing true union '
    + 'unique user using variadic verbose when where window with').split(' '),
);

function quote(name: string): string {
  return /^[a-z_][a-z0-9_]*$/.test(name) && !RESERVED.has(name) ? name : `"${name.replaceAll('"', '""')}"`;
}

export function starterQuery(schema: string, table: string | null): string {
  if (!table) return 'SELECT now();';
  const target = schema === 'public' ? quote(table) : `${quote(schema)}.${quote(table)}`;
  return `SELECT * FROM ${target} LIMIT 100;`;
}
