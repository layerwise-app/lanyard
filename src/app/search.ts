/** Filters and views live in the address as plain, short text. */
export function readSearch(search: Record<string, unknown>): Record<string, string | undefined> {
  const out: Record<string, string> = {};
  for (const key of ['view', 'at', 'ask', 'from', 'to', 'q', 'team', 'place', 'kind', 'language']) {
    const value = search[key];
    if (typeof value === 'string' || typeof value === 'number') out[key] = String(value).slice(0, 120);
  }
  if (out.view !== 'tree' && out.view !== 'list') delete out.view;
  return out;
}

/** The title of a chart page from its path. */
export const pageTitle = (path: string | undefined, name: string): string => {
  const part = (path ?? '').split('/')[0] ?? '';
  const known: Record<string, string> = { people: 'People', new: 'New here', sheets: 'What if', changes: 'Changes', import: 'Import a list', settings: 'Settings' };
  return known[part] ? `${known[part]} - ${name}` : name;
};
