import { cleanChanges, cleanChart, cleanMoves } from '~/org/clean';
import { applyPatches } from '~/org/draft';
import { undoPatches } from '~/org/history';
import { type ImportInput, planImport } from '~/org/import/plan';
import { type Op, applyOps } from '~/org/ops';
import { type Sheet, sheetOps } from '~/org/sheet';
import { plural } from '~/org/text';
import { type Change, type Chart, OrgError, type Patch, companyOf, emptyChart, newId } from '~/org/types';
import { sample } from '~/sample';

/** A chart kept in this browser, in IndexedDB. No account and no server. */
export type LocalKey = 'sample' | 'mine';
export type LocalState = {
  /** `waiting` until the browser's copy has been read. */
  status: 'waiting' | 'empty' | 'ready';
  chart: Chart;
  changes: Change[];
  sheets: Sheet[];
  /** Makes a repeated upload find the same company. */
  uploadKey: string;
  /** The online company this chart was saved to. */
  savedAs: string;
  edited: boolean;
  /** Set when the browser refuses to keep anything. */
  trouble: string;
};

type Kept = Pick<LocalState, 'chart' | 'changes' | 'sheets' | 'uploadKey' | 'savedAs'>;

const openDb = (): Promise<IDBDatabase> =>
  new Promise((resolve, reject) => {
    const request = indexedDB.open('lanyard', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('charts');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

async function read(key: string): Promise<Kept | undefined> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const request = db.transaction('charts').objectStore('charts').get(key);
    request.onsuccess = () => resolve(request.result as Kept | undefined);
    request.onerror = () => reject(request.error);
  });
}

async function write(key: string, value: Kept | undefined): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const work = db.transaction('charts', 'readwrite');
    const store = work.objectStore('charts');
    if (value) store.put(value, key);
    else store.delete(key);
    work.oncomplete = () => resolve();
    work.onerror = () => reject(work.error);
    work.onabort = () => reject(work.error);
  });
}

const you = 'You, in this browser';

export class LocalStore {
  readonly key: LocalKey;
  private state: LocalState;
  private listeners = new Set<() => void>();
  private reading: Promise<void> | null = null;

  constructor(key: LocalKey) {
    this.key = key;
    this.state = this.fresh();
  }

  private fresh(): LocalState {
    const start = this.key === 'sample' ? sample() : { chart: emptyChart('My company'), changes: [] };
    return { status: this.key === 'sample' ? 'ready' : 'waiting', ...start, sheets: [], uploadKey: '', savedAs: '', edited: false, trouble: '' };
  }

  get = (): LocalState => this.state;
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    void this.load();
    return () => this.listeners.delete(listener);
  };

  private set(next: Partial<LocalState>, keep = true): Promise<void> {
    this.state = { ...this.state, ...next };
    for (const listener of this.listeners) listener();
    if (!keep) return Promise.resolve();
    const { chart, changes, sheets, uploadKey, savedAs } = this.state;
    return write(this.key, { chart, changes, sheets, uploadKey, savedAs }).catch(() => {
      this.set({ trouble: 'This browser won’t keep the chart. Export it or make an account before you close this page.' }, false);
    });
  }

  load(): Promise<void> {
    this.reading ??= (async () => {
      try {
        const kept = await read(this.key);
        if (!kept) return void this.set({ status: this.key === 'sample' ? 'ready' : 'empty' }, false);
        this.set(
          {
            chart: cleanChart(kept.chart),
            changes: cleanChanges(kept.changes),
            sheets: (kept.sheets ?? []).map((sheet) => ({ ...sheet, moves: cleanMoves(sheet.moves) })),
            uploadKey: kept.uploadKey ?? '',
            savedAs: kept.savedAs ?? '',
            status: 'ready',
            edited: true
          },
          false
        );
      } catch {
        this.set({ status: this.key === 'sample' ? 'ready' : 'empty', trouble: 'The chart kept in this browser can’t be read.' }, false);
      }
    })();
    return this.reading;
  }

  /** Starts a new chart, from a template or from a list. */
  async start(chart: Chart, say: string) {
    const change: Change = { id: newId('c'), seq: 1, at: new Date().toISOString(), by: you, say, patches: [] };
    await this.set({ chart, changes: [change], sheets: [], uploadKey: newId('u') + newId(), savedAs: '', status: 'ready', edited: true, trouble: '' });
  }

  /** Forgets this browser's copy. The sample goes back to how it was. */
  async reset() {
    this.state = { ...this.fresh(), status: this.key === 'sample' ? 'ready' : 'empty' };
    for (const listener of this.listeners) listener();
    await write(this.key, undefined).catch(() => undefined);
  }

  private record(chart: Chart, patches: Patch[], say: string, more: Partial<LocalState> & { undoes?: string } = {}) {
    const { undoes, ...rest } = more;
    const { changes } = this.state;
    const id = newId('c');
    const last = changes[changes.length - 1];
    const change: Change = {
      id,
      seq: (last?.seq ?? 0) + 1,
      at: new Date(Math.max(Date.now(), last ? Date.parse(last.at) + 1 : 0)).toISOString(),
      by: you,
      say,
      patches,
      ...(undoes && { undoes })
    };
    return this.set({
      chart,
      changes: [...changes.map((item) => (item.id === undoes ? { ...item, undoneBy: id } : item)), change],
      uploadKey: this.state.uploadKey || newId('u') + newId(),
      edited: true,
      status: 'ready',
      ...rest
    });
  }

  async commit(ops: Op[]) {
    const { chart, patches, say } = applyOps(this.state.chart, ops);
    if (patches.length) await this.record(chart, patches, say);
  }

  async undo(changeId: string) {
    const change = this.state.changes.find((item) => item.id === changeId);
    if (!change) throw new OrgError('gone', 'This change is no longer in the list.');
    const patches = undoPatches(this.state.chart, change);
    await this.record(applyPatches(this.state.chart, patches), patches, `Undid: ${change.say}`, { undoes: changeId });
  }

  async importList(input: ImportInput) {
    const first = this.state.status === 'empty';
    const plan = planImport(this.state.chart, input);
    const stop = plan.problems.find((problem) => problem.kind === 'stop');
    if (stop) throw new OrgError('import', stop.say);
    if (first) {
      const top = plan.chart.company.company!;
      return this.start({ ...plan.chart, company: { company: top } }, `Imported a list of ${plural(plan.added.length, 'person', 'people')}`);
    }
    await this.record(plan.chart, plan.patches, `Imported a list: ${plan.added.length} added, ${plan.updated.length} updated`);
  }

  async saveSheet(sheet: Sheet) {
    const others = this.state.sheets.filter((item) => item.id !== sheet.id);
    await this.set({ sheets: [sheet, ...others], uploadKey: this.state.uploadKey || newId('u') + newId(), edited: true });
  }

  async makeReal(sheetId: string) {
    const sheet = this.state.sheets.find((item) => item.id === sheetId);
    if (!sheet || sheet.status !== 'open') throw new OrgError('sheet', 'This sheet is finished.');
    const { chart, patches } = applyOps(this.state.chart, sheetOps(this.state.chart, sheet.moves));
    await this.record(chart, patches, `Made the sheet “${sheet.name}” real: ${plural(sheet.moves.length, 'move')}`, {
      sheets: this.state.sheets.map((item) => (item.id === sheetId ? { ...item, status: 'real', realOn: new Date().toISOString().slice(0, 10) } : item))
    });
  }

  markSaved(companyId: string) {
    return this.set({ savedAs: companyId });
  }

  get name() {
    return companyOf(this.state.chart).name;
  }
}

const stores = new Map<LocalKey, LocalStore>();
export const localStore = (key: LocalKey): LocalStore => {
  // On the server every request gets its own, so nothing is shared.
  if (typeof window === 'undefined') return new LocalStore(key);
  let store = stores.get(key);
  if (!store) stores.set(key, (store = new LocalStore(key)));
  return store;
};
