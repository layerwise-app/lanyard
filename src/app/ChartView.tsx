import { useNavigate } from '@tanstack/react-router';
import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type * as React from 'react';
import { Button } from '~/components/ui/button';
import { Close, Fit, Minus, Plus } from '~/components/ui/marks';
import { config } from '~/lanyard.config';
import { ask } from '~/org/ask';
import { chain } from '~/org/chain';
import { sayDay, today } from '~/org/dates';
import { type Op, defaultBoss } from '~/org/ops';
import { indexOf } from '~/org/query';
import { compare, laySheet } from '~/org/sheet';
import { plural } from '~/org/text';
import type { Chart } from '~/org/types';
import { type CanvasHandle, ChartCanvas } from './ChartCanvas';
import { ListView } from './ListView';
import { useWork } from './bits';
import { type Asked, Dialogs } from './dialogs';
import { AskPanel, ChainPanel, PersonPanel, SheetPanel, TeamPanel } from './panels';
import { useSpace } from './workspace';

const ExportDialog = lazy(() => import('./ExportDialog'));

export type ChartSearch = { view?: 'tree' | 'list'; at?: string; ask?: string; from?: string; to?: string };

/** The chart with everything around it. The landing page embeds the same one. */
export function ChartView({ search = {}, embedded, children, examples }: { search?: ChartSearch; embedded?: boolean; children?: React.ReactNode; examples?: string[] }) {
  const space = useSpace();
  const navigate = useNavigate();
  const [mode, setMode] = useState<'plan' | 'tree' | 'list'>(search.view ?? 'plan');
  const [chosen, setChosen] = useState(search.at ?? '');
  const [question, setQuestion] = useState(search.ask ?? '');
  const [pair, setPair] = useState<{ from: string; to: string } | null>(search.from ? { from: search.from, to: search.to ?? '' } : null);
  const [day, setDay] = useState('');
  const [past, setPast] = useState<Chart | null>(null);
  const [asked, setAsked] = useState<Asked>(null);
  const [exporting, setExporting] = useState(false);
  const [showSheet, setShowSheet] = useState(true);
  const [note, setNote] = useState('');
  const canvas = useRef<CanvasHandle>(null);
  const askBox = useRef<HTMLInputElement>(null);
  const dayWork = useWork();

  const { sheet } = space;
  const base = past ?? space.chart;
  const laid = useMemo(() => (sheet && !past ? laySheet(base, sheet.moves) : null), [sheet, base, past]);
  const chart = laid?.chart ?? base;
  const { moved, left } = useMemo(() => {
    if (!laid) return { moved: undefined, left: undefined };
    const diff = compare(base, laid.chart);
    const was = indexOf(base);
    const gone = new Map<string, string[]>();
    for (const { id } of diff.teams) {
      const team = was.teamOf(id)?.id;
      if (team && laid.chart.team[team]) gone.set(team, [...(gone.get(team) ?? []), id]);
    }
    return { moved: new Set([...diff.teams, ...diff.bosses].map((item) => item.id)), left: gone };
  }, [laid, base]);

  const team = chart.team[chosen] ? chosen : '';
  const person = team ? '' : chosen;
  const frozen = Boolean(past) || space.kind === 'outside';
  const mayMove = space.canSheet && config.parts.sheets && !frozen && (!sheet || (space.ownSheet(sheet) && sheet.status === 'open'));

  const answers = useMemo(() => (question.trim().length > 1 ? ask(chart, question) : null), [chart, question]);
  const lit = useMemo(() => (pair ? undefined : answers?.map((answer) => answer.id)), [answers, pair]);
  const steps = useMemo(() => (pair?.from && pair.to ? chain(chart, pair.from, pair.to) : null), [chart, pair]);
  const way = useMemo(() => (pair ? (steps?.length ? [pair.from, ...steps.map((step) => step.to)] : [pair.from, pair.to].filter(Boolean)) : undefined), [pair, steps]);

  // The address follows the view, so it can be bookmarked and sent.
  useEffect(() => {
    if (embedded) return;
    const timer = window.setTimeout(() => {
      const next = { ...(mode !== 'plan' && { view: mode }), ...(chosen && { at: chosen }), ...(question.trim() && { ask: question.trim() }), ...(pair?.from && { from: pair.from }), ...(pair?.to && { to: pair.to }) };
      void navigate({ to: '.', search: next as never, replace: true, resetScroll: false });
    }, 300);
    return () => window.clearTimeout(timer);
  }, [mode, chosen, question, pair, embedded, navigate]);

  useEffect(() => {
    if (!note) return;
    const timer = window.setTimeout(() => setNote(''), 7000);
    return () => window.clearTimeout(timer);
  }, [note]);

  const pick = useCallback(
    (id: string) => {
      if (pair) return setPair((now) => (now?.from && now.from !== id ? { from: now.from, to: id } : { from: id, to: '' }));
      setChosen(id);
      setQuestion('');
    },
    [pair]
  );
  const pickAndShow = (id: string) => {
    if (pair) setPair(null);
    setQuestion('');
    setChosen(id);
    // After the panel has taken its space.
    window.setTimeout(() => canvas.current?.show(id), 60);
  };
  const startChain = (from: string) => {
    setQuestion('');
    setPair({ from, to: '' });
  };
  const close = () => {
    setPair(null);
    setQuestion('');
    setChosen('');
    if (sheet && !pair && !question && !chosen) setShowSheet(false);
    canvas.current?.focus();
  };
  const move = (op: Op) => {
    try {
      space.move(op);
      setChosen('');
      setShowSheet(true);
      setNote('');
    } catch (error) {
      setNote(error instanceof Error ? error.message : 'This move can’t be made.');
    }
  };
  const drop = (id: string, teamId: string) => {
    const index = indexOf(chart);
    move({ op: 'movePerson', id, teamId, bossId: defaultBoss(chart, teamId, id), was: { teamId: index.teamOf(id)?.id ?? '', bossId: index.managerOf(id) } });
  };
  const dropTeam = (id: string, parentId: string) => move({ op: 'moveTeam', id, parentId, was: { parentId: chart.team[id]?.parentId ?? '' } });

  const onKey = (key: string, id: string): boolean => {
    if (key === 't' || key === 'T') setMode((now) => (now === 'tree' ? 'plan' : 'tree'));
    else if (key === '/') askBox.current?.focus();
    else if (key === 'Escape') close();
    else if ((key === 'm' || key === 'M') && id && mayMove) setAsked({ what: 'move', id });
    else if (key === 'Enter' && id && chart.person[id] && chart === space.chart) void navigate({ to: `${space.base}/people/${id}` as '/' });
    else return false;
    return true;
  };
  // T and / also work before the plan has the focus.
  const keys = useRef(onKey);
  keys.current = onKey;
  useEffect(() => {
    if (embedded) return;
    const listen = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) || target.closest('[role=dialog]')) return;
      if (['t', 'T', '/', 'Escape'].includes(event.key) && keys.current(event.key, '')) event.preventDefault();
    };
    window.addEventListener('keydown', listen);
    return () => window.removeEventListener('keydown', listen);
  }, [embedded]);

  const pickDay = (next: string) =>
    dayWork.run(async () => {
      const now = today();
      if (!next || next >= now) {
        setDay('');
        return setPast(null);
      }
      const then = await space.chartOn(next);
      setDay(next);
      setPast(then);
      setChosen('');
    });

  const people = Object.keys(chart.person).length;
  const empty = !people && !Object.keys(chart.job).length && !Object.keys(chart.team).length;
  const segment = 'min-h-11 px-3 text-[15px] font-semibold sm:px-4 aria-pressed:bg-navy aria-pressed:text-white not-aria-pressed:hover:bg-fog';

  return (
    <div className='relative flex min-h-0 flex-1 flex-col'>
      <div className='no-print z-10 flex flex-wrap items-stretch border-y-2 border-navy bg-white'>
        {config.parts.ask ? (
          <form
            role='search'
            className='flex min-w-0 flex-1 basis-full items-center bg-yellow sm:basis-72'
            onSubmit={(event) => {
              event.preventDefault();
              if (answers?.[0]) pickAndShow(answers[0].id);
            }}
          >
            <label htmlFor='ask' className='shrink-0 pl-4 font-display text-[15px] sm:pl-5 sm:text-base'>Who do I ask</label>
            <input
              ref={askBox}
              id='ask'
              type='text'
              autoComplete='off'
              enterKeyHint='search'
              placeholder={examples?.[0] ? `about ${examples[0]}?` : 'about a refund?'}
              value={question}
              onChange={(event) => {
                setQuestion(event.target.value);
                setPair(null);
              }}
              onKeyDown={(event) => event.key === 'Escape' && (setQuestion(''), canvas.current?.focus())}
              className='min-h-12 w-full min-w-0 bg-transparent px-2.5 text-base text-navy placeholder:text-navy/75 focus-visible:-outline-offset-4'
            />
            {question ? (
              <button type='button' aria-label='Clear the question' onClick={() => setQuestion('')} className='grid size-12 shrink-0 place-items-center hover:bg-navy hover:text-white'><Close className='size-4' /></button>
            ) : null}
          </form>
        ) : null}
        <div className='flex min-w-0 flex-1 basis-full items-stretch justify-between max-sm:border-t-2 max-sm:border-navy sm:flex-none sm:basis-auto'>
          <div role='group' aria-label='View' className='flex items-stretch sm:border-l-2 sm:border-navy'>
            {(['plan', 'tree', 'list'] as const).map((item) => (
              <button key={item} type='button' aria-pressed={mode === item} onClick={() => setMode(item)} className={segment} {...(item === 'tree' && { 'aria-keyshortcuts': 't', title: 'Press T to switch between the plan and the tree' })}>
                {item === 'plan' ? 'Plan' : item === 'tree' ? 'Tree' : 'List'}
              </button>
            ))}
          </div>
          <div className='flex items-stretch'>
            {config.parts.chain && !empty ? (
              <button type='button' aria-pressed={Boolean(pair)} onClick={() => (pair ? setPair(null) : startChain(person && chart.person[person] ? person : ''))} className={`${segment} border-l-2 border-navy`}>
                2 people
              </button>
            ) : null}
            {!embedded && space.kind !== 'outside' && config.parts.history ? (
              <label className='relative hidden min-h-11 items-center border-l-2 border-navy px-4 text-[15px] font-semibold focus-within:outline-3 focus-within:-outline-offset-4 focus-within:outline-red hover:bg-fog md:flex'>
                <span>As of {day ? sayDay(day) : 'today'}</span>
                <input type='date' aria-label='Show the chart as it was on a day' value={day || today()} max={today()} onChange={(event) => void pickDay(event.target.value)} onClick={(event) => event.currentTarget.showPicker?.()} className='absolute inset-0 size-full cursor-pointer opacity-0' />
              </label>
            ) : null}
            {!embedded ? (
              <button type='button' onClick={() => setExporting(true)} disabled={empty} className='min-h-11 border-l-2 border-navy bg-white px-3 text-[15px] font-semibold hover:bg-navy hover:text-white disabled:text-slate sm:px-4'>
                Export
              </button>
            ) : null}
          </div>
        </div>
      </div>

      {examples && !question && !sheet ? (
        <p className='no-print hidden items-center gap-x-4 sm:flex overflow-x-auto border-b-2 border-navy bg-white px-4 text-[15px] whitespace-nowrap [scrollbar-width:none] sm:px-5'>
          <span>Try</span>
          {examples.map((item) => (
            <button key={item} type='button' className='min-h-11 font-semibold underline underline-offset-4 hover:decoration-[3px]' onClick={() => { setPair(null); setQuestion(item); }}>{item}</button>
          ))}
        </p>
      ) : null}
      {past ? (
        <div className='no-print flex flex-wrap items-center justify-between gap-x-4 bg-navy px-5 py-1.5 text-white on-dark'>
          <p className='text-[15px]'>The chart as it was at the end of <strong className='font-semibold'>{sayDay(day)}</strong>. It can’t be changed here.</p>
          <Button look='plain' className='min-h-9' onClick={() => pickDay('')}>Back to today</Button>
        </div>
      ) : null}
      {dayWork.error ? <p role='alert' className='bg-red px-5 py-2 font-semibold text-white'>{dayWork.error}</p> : null}
      {sheet && !past ? <SheetBar embedded={embedded} open={showSheet && !chosen && !question && !pair} onShow={() => { setChosen(''); setQuestion(''); setPair(null); setShowSheet(true); }} moves={sheet.moves.length} onProblem={setNote} /> : null}

      <div className='relative flex min-h-0 flex-1 flex-col lg:flex-row'>
        <div className='relative min-h-0 min-w-0 flex-1 bg-fog'>
          {empty ? (
            <div className='grid size-full place-items-center p-6 text-center'>
              <div className='flex max-w-md flex-col items-center gap-4'>
                <h2 className='display-2'>An empty deck.</h2>
                <p className='text-lg text-slate'>{past ? 'Nobody was in the chart on this day.' : 'Add the first person, or paste a list with everyone at once.'}</p>
                {!past && space.isAdmin ? (
                  <div className='flex flex-wrap justify-center gap-3'>
                    <Button onClick={() => navigate({ to: `${space.base}/import` as '/' })}>Paste a list</Button>
                    <Button look='line' onClick={() => setAsked({ what: 'add' })}>Add a person</Button>
                  </div>
                ) : null}
              </div>
            </div>
          ) : mode === 'list' ? (
            <ListView chart={chart} moved={moved} frozen={frozen} onPick={pick} onAsk={setAsked} onChain={startChain} />
          ) : (
            <>
              <ChartCanvas
                handle={canvas}
                mode={mode}
                chart={chart}
                left={left}
                moved={moved}
                chosen={person}
                chosenTeam={team}
                lit={lit}
                way={way}
                photoBase={space.photoBase}
                embedded={embedded}
                canMove={mayMove}
                onPick={pick}
                onPickTeam={(id) => !pair && (setQuestion(''), setChosen(id))}
                onNothing={() => !pair && (setChosen(''), setQuestion(''))}
                onDrop={drop}
                onDropTeam={dropTeam}
                onKey={onKey}
                label={`${chart.company.company?.name}: ${plural(people, 'person', 'people')} in ${plural(Object.keys(chart.team).length, 'team')}`}
              >
                {children}
              </ChartCanvas>
              <div className='no-print absolute top-1.5 right-1.5 flex border-2 border-navy bg-white max-lg:flex-col sm:top-3 sm:right-3'>
                {([['Zoom in', Plus, () => canvas.current?.zoom(1.6)], ['Zoom out', Minus, () => canvas.current?.zoom(1 / 1.6)], ['Show everything', Fit, () => canvas.current?.fit()]] as const).map(([label, Mark, act]) => (
                  <button key={label} type='button' aria-label={label} title={label} onClick={act} className='grid size-9 place-items-center hover:bg-navy hover:text-white sm:size-10'><Mark className='size-4' /></button>
                ))}
              </div>
            </>
          )}
          {note ? (
            <p role='alert' className='absolute inset-x-3 bottom-3 z-30 mx-auto w-fit max-w-xl bg-red px-4 py-3 text-base font-semibold text-white'>{note}</p>
          ) : null}
        </div>
        {pair ? (
          <ChainPanel chart={chart} from={pair.from} to={pair.to} steps={steps} onFrom={(from) => setPair({ ...pair, from })} onTo={(to) => setPair({ ...pair, to })} onClose={close} onPick={pickAndShow} />
        ) : answers ? (
          <AskPanel chart={chart} question={question} answers={answers} onClose={close} onPick={pickAndShow} />
        ) : person ? (
          <PersonPanel chart={chart} id={person} onClose={close} onPick={pickAndShow} onAsk={setAsked} onChain={startChain} frozen={frozen} />
        ) : team ? (
          <TeamPanel chart={chart} id={team} onClose={close} onPick={pickAndShow} onPickTeam={pickAndShow} onAsk={setAsked} frozen={frozen} />
        ) : sheet && laid && showSheet ? (
          <SheetPanel before={base} after={laid.chart} sheet={sheet} problems={laid.problems} said={laid.said} onClose={() => setShowSheet(false)} onPick={pickAndShow} />
        ) : null}
      </div>
      <Dialogs asked={asked} onClose={() => setAsked(null)} chart={chart} onDone={(id) => (space.sheet ? setChosen('') : pickAndShow(id))} />
      {exporting ? (
        <Suspense fallback={null}>
          <ExportDialog chart={chart} mode={mode === 'tree' ? 'tree' : 'plan'} teamId={team} day={day} sheetName={laid ? sheet!.name : ''} onClose={() => setExporting(false)} />
        </Suspense>
      ) : null}
    </div>
  );
}

function SheetBar({ embedded, open, onShow, moves, onProblem }: { embedded?: boolean; open: boolean; onShow: () => void; moves: number; onProblem: (note: string) => void }) {
  const space = useSpace();
  const navigate = useNavigate();
  const sheet = space.sheet!;
  const own = space.ownSheet(sheet) && sheet.status === 'open';
  const act = 'min-h-10 px-3 text-[15px] font-semibold underline-offset-4 hover:bg-white hover:text-navy';
  return (
    <div className='on-dark no-print z-10 flex flex-wrap items-center gap-x-1 bg-red pr-2 pl-3 text-white sm:pl-5'>
      <span className='sr-only'>What-if sheet:</span>
      {own ? (
        <input aria-label='Name of this sheet' value={sheet.name} maxLength={80} onChange={(event) => space.renameSheet(event.target.value)} className='min-h-10 w-44 min-w-0 flex-1 border-b-2 border-transparent bg-transparent font-display text-[15px] hover:border-white focus-visible:-outline-offset-2 sm:max-w-64' />
      ) : (
        <strong className='flex-1 py-2 font-display text-[15px] font-normal'>{sheet.name}, by {sheet.by}</strong>
      )}
      <span role='status' className='px-2 text-sm'>
        {plural(moves, 'move')}, {space.sheetSaving === 'failed' ? 'not saved. Check your connection' : space.sheetSaving === 'saving' ? 'saving…' : 'the real chart is unchanged'}
      </span>
      <span className='flex flex-wrap sm:ml-auto'>
        {!open ? <button type='button' className={act} onClick={onShow}>What would change</button> : null}
        {sheet.id && !embedded ? <button type='button' className={act} onClick={() => navigate({ to: `${space.base}/sheets/${sheet.id}` as '/' })}>Share or make real</button> : null}
        {own ? (
          <button type='button' className={act} onClick={() => space.throwAway(sheet).catch((error: Error) => onProblem(error.message))}>Throw away</button>
        ) : null}
        <button type='button' className={act} onClick={() => space.layDown(null)}>Put away</button>
      </span>
    </div>
  );
}
