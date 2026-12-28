const UNITS = ['B', 'KB', 'MB', 'GB', 'TB'];

export function formatBytes(bytes: number): string {
  let value = bytes;
  let unit = 0;
  // Compared after rounding, so 1023.99 KB reads "1 MB" and never "1024 KB".
  while (Math.round(value * 10) / 10 >= 1024 && unit < UNITS.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${Math.round(value * 10) / 10} ${UNITS[unit]}`;
}

/** PostgreSQL's estimate, not a count, so anything but zero is marked as approximate. */
export function formatRowCount(rows: number): string {
  if (rows <= 0) return '0 rows';
  return `~${rows.toLocaleString('en-US')} ${rows === 1 ? 'row' : 'rows'}`;
}

const SHORT_TYPES: Record<string, string> = {
  'timestamp with time zone': 'timestamptz',
  'timestamp without time zone': 'timestamp',
  'time with time zone': 'timetz',
  'time without time zone': 'time',
  'character varying': 'varchar',
};

export function shortType(dataType: string): string {
  return SHORT_TYPES[dataType] ?? dataType;
}

const ISO_INSTANT = /^(\d{4,}-\d{2}-\d{2})T(\d{2}:\d{2}:\d{2})(?:\.(\d{3}))?Z$/;

/** How a value reads in the grid. Editing always starts from the raw value instead. */
export function displayCell(value: unknown, dataType: string): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'object') return JSON.stringify(value);
  const text = String(value);
  if (dataType !== 'date' && !dataType.startsWith('timestamp')) return text;
  const match = ISO_INSTANT.exec(text);
  if (!match) return text;
  const [, day, time, millis = '000'] = match;
  if (dataType === 'date' && time === '00:00:00' && millis === '000') return day!;
  return `${day} ${time}${millis === '000' ? '' : `.${millis}`} UTC`;
}
