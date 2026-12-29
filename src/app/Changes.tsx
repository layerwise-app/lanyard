import { useEffect, useState } from 'react';
import { Button } from '~/components/ui/button';
import { Note } from '~/components/ui/field';
import { config } from '~/lanyard.config';
import { sayDay } from '~/org/dates';
import { factsOf } from '~/org/history';
import type { Change } from '~/org/types';
import { Page, Problem, SpaceLink, useWork } from './bits';
import { useSpace } from './workspace';

const dayOf = (at: string) => new Intl.DateTimeFormat('en-CA').format(new Date(at));
const hour = (at: string) => new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' }).format(new Date(at));

/** Who changed what and when, with what was there before. */
export function Changes() {
  const space = useSpace();
  const [list, setList] = useState<(Change & { mine?: boolean })[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState('');
  const [shown, setShown] = useState(40);
  const work = useWork();
  const load = () => {
    setFailed(false);
    space.history().then(setList, () => setFailed(true));
  };
  useEffect(load, [space.chart]);
  const days = new Map<string, NonNullable<typeof list>>();
  for (const change of (list ?? []).slice(0, shown)) days.set(dayOf(change.at), [...(days.get(dayOf(change.at)) ?? []), change]);
  return (
    <Page title='Changes' about='Everything that changed, who changed it, and what was there before. Undoing adds a new line, so nothing is ever lost.'>
      <Problem>{work.error}</Problem>
      {failed ? <Note tone='red' role='alert' className='flex flex-wrap items-center justify-between gap-3'>The changes couldn’t be loaded.<Button look='dark' size='sm' onClick={load}>Try again</Button></Note> : null}
      {!list && !failed ? <p role='status' className='text-lg text-slate'>Getting the changes…</p> : null}
      {list && !list.length ? <p className='text-lg'>Nothing has changed yet.</p> : null}
      <div className='flex flex-col gap-10'>
        {[...days].map(([day, changes]) => (
          <section key={day}>
            <h2 className='display-3 border-b-2 border-navy pb-2'>{sayDay(day)}</h2>
            <ul>
              {changes.map((change) => {
                const mayUndo = change.patches.length > 0 && !change.undoneBy && (space.isAdmin || change.mine);
                return (
                  <li key={change.id} className='border-b border-line py-3'>
                    <div className='flex flex-wrap items-start justify-between gap-x-6 gap-y-2'>
                      <div className='min-w-0 flex-1 basis-64'>
                        <p className={`text-[17px] leading-snug font-semibold ${change.undoneBy ? 'text-slate line-through' : ''}`}>{change.say}</p>
                        <p className='text-[15px] text-slate'>{change.by}, {hour(change.at)}{change.undoneBy ? '. Undone later' : ''}</p>
                      </div>
                      <div className='flex gap-5'>
                        {change.patches.length ? <Button look='plain' className='min-h-9' aria-expanded={open === change.id} onClick={() => setOpen(open === change.id ? '' : change.id)}>{open === change.id ? 'Hide' : 'Before and after'}</Button> : null}
                        {mayUndo ? <Button look='plain' className='min-h-9' disabled={work.busy} onClick={() => work.run(() => space.undo(change.id))}>Undo<span className='sr-only'>: {change.say}</span></Button> : null}
                      </div>
                    </div>
                    {open === change.id ? <Facts change={change} /> : null}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
      {list && list.length > shown ? <Button look='line' className='mt-8' onClick={() => setShown(shown + 80)}>Show earlier changes</Button> : null}
      {list && list.length >= config.limits.changesShown ? <p className='mt-6 text-slate'>This page shows the last {config.limits.changesShown} changes. Older days are still there: choose a date <SpaceLink to='' className='underline underline-offset-4'>on the plan</SpaceLink>.</p> : null}
    </Page>
  );
}

function Facts({ change }: { change: Change }) {
  const { chart } = useSpace();
  const facts = factsOf(change, chart);
  return (
    <div className='mt-3 overflow-x-auto bg-fog'>
      <table className='w-full text-left text-[15px]'>
        <thead><tr className='border-b border-line'><th className='px-3 py-2 font-semibold'>What</th><th className='px-3 py-2 font-semibold'>Before</th><th className='px-3 py-2 font-semibold'>After</th></tr></thead>
        <tbody>
          {facts.slice(0, 60).map((fact, i) => <tr key={i} className='border-b border-line align-top last:border-0'><td className='px-3 py-2'>{fact.what}</td><td className='px-3 py-2'>{fact.from}</td><td className='px-3 py-2 font-semibold'>{fact.to}</td></tr>)}
        </tbody>
      </table>
      {facts.length > 60 ? <p className='px-3 py-2 text-sm'>And {facts.length - 60} more.</p> : null}
    </div>
  );
}
