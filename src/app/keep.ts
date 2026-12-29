import { call, uploadPhoto } from '~/server/rpc';
import { type LocalStore, localStore } from './local';

/** Moves the chart in this browser online: people, history, sheets, and
 * portraits. Repeating it finds the same company again. */
export async function saveOnline(store: LocalStore): Promise<string> {
  await store.load();
  const { chart, changes, sheets, uploadKey } = store.get();
  const { companyId } = await call('createCompany', {
    key: uploadKey || 'chart',
    chart,
    changes,
    sheets: sheets.filter((sheet) => sheet.status === 'open').map(({ name, note, moves }) => ({ name, note, moves }))
  });
  for (const person of Object.values(chart.person)) {
    if (!person.photo.startsWith('data:')) continue;
    const file = await (await fetch(person.photo)).blob();
    // 1 lost portrait must not stop the rest; it can be added again.
    await uploadPhoto({ companyId, personId: person.id, alt: person.photoAlt, file }).catch(() => undefined);
  }
  await store.markSaved(companyId);
  return companyId;
}

/** What this browser holds that isn't online yet, if anything. */
export async function unsavedChart(): Promise<LocalStore | null> {
  for (const key of ['mine', 'sample'] as const) {
    const store = localStore(key);
    await store.load();
    const { status, edited, savedAs } = store.get();
    if (status === 'ready' && edited && !savedAs) return store;
  }
  return null;
}
