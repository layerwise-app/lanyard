import { useRouter } from '@tanstack/react-router';
import { createContext, use, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type * as React from 'react';
import { applyPatches } from '~/org/draft';
import { chartAt, endOfDay } from '~/org/history';
import type { ImportInput } from '~/org/import/plan';
import type { Op } from '~/org/ops';
import { type Sheet, type SheetMove, laySheet } from '~/org/sheet';
import { type Change, type Chart, OrgError, type Viewer, newId } from '~/org/types';
import { mayDo } from '~/org/visibility';
import { type Result, call, uploadPhoto } from '~/server/rpc';
import { type LocalKey, type LocalState, localStore } from './local';

export type SpaceKind = 'sample' | 'mine' | 'online' | 'outside';

export type Space = {
  kind: SpaceKind;
  /** Where this chart's pages live, like /chart or /dashboard/123. */
  base: string;
  status: LocalState['status'];
  trouble: string;
  chart: Chart;
  me: Viewer & { memberId: string };
  /** Whether this person drew the sheet and may change it. */
  ownSheet: (sheet: Sheet) => boolean;
  photoBase: string;
  savedAs: string;
  edited: boolean;
  can: (op: Op) => boolean;
  /** Whether this person may draw what-if sheets. */
  canSheet: boolean;
  isAdmin: boolean;
  commit: (ops: Op[]) => Promise<void>;
  undo: (changeId: string) => Promise<void>;
  history: () => Promise<(Change & { mine?: boolean })[]>;
  chartOn: (day: string) => Promise<Chart>;
  importList: (input: ImportInput) => Promise<void>;
  setPhoto: (personId: string, file: Blob, alt: string) => Promise<void>;
  sheets: Sheet[];
  loadSheets: () => Promise<Sheet[]>;
  /** The sheet that lies on the plan right now. */
  sheet: Sheet | null;
  sheetSaving: 'saved' | 'saving' | 'failed';
  layDown: (sheet: Sheet | null) => void;
  /** Adds a move. Starts a new sheet when none lies on the plan. */
  move: (op: Op) => void;
  takeBack: (moveId: string) => void;
  renameSheet: (name: string) => void;
  makeReal: (sheet: Sheet) => Promise<void>;
  throwAway: (sheet: Sheet) => Promise<void>;
  putSheet: (sheet: Sheet) => void;
  refresh: () => Promise<void>;
};

const Context = createContext<Space | null>(null);

export function useSpace(): Space {
  const space = use(Context);
  if (!space) throw new Error('useSpace needs a workspace around it');
  return space;
}

const freshSheet = (by: string): Sheet => ({
  id: '', name: 'What-if sheet', note: '', by, byId: '', at: new Date().toISOString(), status: 'open', realOn: '', moves: [], shared: [], held: ''
});

const always = () => true;

/** What both kinds of workspace share: the sheet on the plan. */
function useSheets(save: (sheet: Sheet) => Promise<Sheet>, chart: Chart, own: (sheet: Sheet) => boolean) {
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [sheetSaving, setSaving] = useState<'saved' | 'saving' | 'failed'>('saved');
  const now = useRef<Sheet | null>(null);
  const timer = useRef(0);
  const busy = useRef<Promise<void>>(Promise.resolve());
  now.current = sheet;

  const store = useCallback(
    (next: Sheet) => {
      now.current = next;
      setSheet(next);
      setSaving('saving');
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => {
        // 1 save at a time, or a new sheet would be made twice.
        busy.current = busy.current.then(async () => {
          const latest = now.current;
          if (!latest) return;
          try {
            const saved = await save(latest);
            const again = now.current;
            if (again && (again.id === latest.id || !latest.id)) setSheet((now.current = { ...again, id: saved.id, byId: saved.byId }));
            setSaving('saved');
          } catch {
            setSaving('failed');
          }
        });
      }, 350);
    },
    [save]
  );

  return {
    sheet,
    sheetSaving,
    layDown: useCallback((next: Sheet | null) => {
      now.current = next;
      setSheet(next);
      setSaving('saved');
    }, []),
    move: useCallback(
      (op: Op) => {
        const base = now.current ?? freshSheet('You');
        if (!own(base)) throw new OrgError('sheet', `Only ${base.by} can change this sheet. Put it away to draw your own.`);
        if (base.status !== 'open') throw new OrgError('sheet', 'This sheet has a date. Take the date off to change it.');
        const moves: SheetMove[] = [...base.moves, { id: newId('m'), op }];
        const { problems } = laySheet(chart, moves);
        const stop = problems.find((problem) => problem.kind === 'stop' && problem.moveId === moves[moves.length - 1]!.id);
        if (stop) throw new OrgError('sheet', stop.say);
        store({ ...base, moves });
      },
      [chart, store, own]
    ),
    takeBack: useCallback(
      (moveId: string) => {
        if (now.current) store({ ...now.current, moves: now.current.moves.filter((move) => move.id !== moveId) });
      },
      [store]
    ),
    renameSheet: useCallback(
      (name: string) => {
        if (now.current) store({ ...now.current, name });
      },
      [store]
    ),
    /** Waits for the last save, so that a button never acts on an old sheet. */
    settle: useCallback(async () => {
      await new Promise((resolve) => window.setTimeout(resolve, 380));
      await busy.current;
      return now.current;
    }, []),
    setSheet
  };
}

export function LocalWorkspace({ which, base, children }: { which: LocalKey; base: string; children: React.ReactNode }) {
  const [store] = useState(() => localStore(which));
  const state = useSyncExternalStore(store.subscribe, store.get, store.get);
  const save = useCallback(
    async (sheet: Sheet) => {
      const saved = { ...sheet, id: sheet.id || newId('sh') };
      await store.saveSheet(saved);
      return saved;
    },
    [store]
  );
  const { settle, setSheet: _, ...sheets } = useSheets(save, state.chart, always);
  const { layDown } = sheets;
  const space = useMemo<Space>(
    () => ({
      kind: which,
      base,
      status: state.status,
      trouble: state.trouble,
      chart: state.chart,
      me: { role: 'admin', personId: '', memberId: '' },
      photoBase: '',
      savedAs: state.savedAs,
      edited: state.edited,
      can: () => true,
      canSheet: true,
      ownSheet: always,
      isAdmin: true,
      commit: (ops) => store.commit(ops),
      undo: (id) => store.undo(id),
      history: async () => [...store.get().changes].reverse(),
      chartOn: async (day) => chartAt(store.get().chart, store.get().changes, endOfDay(day)),
      importList: (input) => store.importList(input),
      setPhoto: async (personId, file, alt) => {
        const photo = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = () => reject(new OrgError('photo', 'This picture can’t be read.'));
          reader.readAsDataURL(file);
        });
        await store.commit([{ op: 'editPerson', id: personId, set: { photo, photoAlt: alt } }]);
      },
      sheets: state.sheets,
      loadSheets: async () => store.get().sheets,
      ...sheets,
      makeReal: async (sheet) => {
        const latest = (await settle()) ?? sheet;
        await store.makeReal(latest.id || sheet.id);
        layDown(null);
      },
      throwAway: async (sheet) => {
        const latest = sheet.id ? sheet : await settle();
        if (latest?.id) await store.saveSheet({ ...latest, status: 'thrown away' });
        layDown(null);
      },
      putSheet: () => undefined,
      refresh: async () => undefined
    }),
    [which, base, state, store, sheets.sheet, sheets.sheetSaving, sheets.move]
  );
  return <Context value={space}>{children}</Context>;
}

export function OnlineWorkspace({ companyId, first, children }: { companyId: string; first: Result<'getCompany'>; children: React.ReactNode }) {
  const router = useRouter();
  const [data, setData] = useState(first);
  const [list, setList] = useState<Sheet[]>([]);
  useEffect(() => setData(first), [first]);

  const refresh = useCallback(async () => setData(await call('getCompany', { companyId })), [companyId]);
  // Coming back to the tab shows what others did in the meantime.
  useEffect(() => {
    let last = Date.now();
    const onShow = () => {
      if (document.visibilityState !== 'visible' || Date.now() - last < 30_000) return;
      last = Date.now();
      refresh().catch(() => undefined);
    };
    document.addEventListener('visibilitychange', onShow);
    return () => document.removeEventListener('visibilitychange', onShow);
  }, [refresh]);

  const loadSheets = useCallback(async () => {
    const sheets = await call('listSheets', { companyId });
    setList(sheets);
    return sheets;
  }, [companyId]);
  const save = useCallback(
    async (sheet: Sheet) => {
      const saved = await call('saveSheet', { companyId, ...(sheet.id && { sheetId: sheet.id }), name: sheet.name, note: sheet.note, moves: sheet.moves });
      setList((now) => [saved, ...now.filter((item) => item.id !== saved.id)]);
      return saved;
    },
    [companyId]
  );
  const { userId } = data.me;
  const ownSheet = useCallback((sheet: Sheet) => !sheet.id || sheet.byId === userId, [userId]);
  const { settle, setSheet, ...sheets } = useSheets(save, data.chart, ownSheet);
  const { layDown } = sheets;

  const space = useMemo<Space>(() => {
    const viewer: Viewer = { role: data.me.role, personId: data.me.personId };
    return {
      kind: 'online',
      base: `/dashboard/${companyId}`,
      status: 'ready',
      trouble: '',
      chart: data.chart,
      me: { ...viewer, memberId: data.me.memberId },
      photoBase: `/api/photo/${companyId}`,
      savedAs: companyId,
      edited: true,
      can: (op) => mayDo(data.chart, viewer, op),
      canSheet: viewer.role !== 'member',
      ownSheet,
      isAdmin: viewer.role === 'admin',
      commit: async (ops) => {
        const done = await call('commit', { companyId, ops });
        const { change } = done;
        // The next number means nobody else saved in between.
        if (change && done.seq === data.seq + 1) setData((now) => ({ ...now, seq: done.seq, chart: applyPatches(now.chart, change.patches) }));
        else await refresh();
      },
      undo: async (changeId) => {
        await call('undo', { companyId, changeId });
        await refresh();
      },
      history: () => call('history', { companyId }),
      chartOn: async (day) => (await call('chartOn', { companyId, at: endOfDay(day) })).chart,
      importList: async (input) => {
        await call('importList', { companyId, input });
        await refresh();
      },
      setPhoto: async (personId, file, alt) => {
        await uploadPhoto({ companyId, personId, alt, file });
        await refresh();
      },
      sheets: list,
      loadSheets,
      ...sheets,
      makeReal: async (sheet) => {
        const latest = (await settle()) ?? sheet;
        await call('makeReal', { companyId, sheetId: latest.id || sheet.id });
        layDown(null);
        await Promise.all([refresh(), loadSheets()]);
        await router.invalidate();
      },
      throwAway: async (sheet) => {
        const latest = sheet.id ? sheet : await settle();
        if (latest?.id) await call('throwAway', { companyId, sheetId: latest.id });
        layDown(null);
        await loadSheets();
      },
      putSheet: (sheet) => {
        setList((now) => [sheet, ...now.filter((item) => item.id !== sheet.id)]);
        setSheet((now) => (now && now.id === sheet.id ? sheet : now));
      },
      refresh
    };
  }, [companyId, data, list, refresh, loadSheets, sheets.sheet, sheets.sheetSaving, sheets.move]);
  return <Context value={space}>{children}</Context>;
}

/** Read-only, for links given to outsiders. */
export function OutsideWorkspace({ chart, base, children }: { chart: Chart; base: string; children: React.ReactNode }) {
  const space = useMemo<Space>(() => {
    const no = async () => {
      throw new OrgError('role', 'This chart can only be read.');
    };
    return {
      kind: 'outside', base, status: 'ready', trouble: '', chart, me: { role: 'member', personId: '', memberId: '' }, photoBase: '', savedAs: '', edited: false,
      can: () => false, canSheet: false, ownSheet: () => false, isAdmin: false, commit: no, undo: no, history: async () => [], chartOn: no, importList: no, setPhoto: no, sheets: [], loadSheets: async () => [],
      sheet: null, sheetSaving: 'saved', layDown: () => undefined, move: () => undefined, takeBack: () => undefined, renameSheet: () => undefined, makeReal: no, throwAway: no, putSheet: () => undefined, refresh: async () => undefined
    };
  }, [chart, base]);
  return <Context value={space}>{children}</Context>;
}
