import { useState } from 'react';
import { Button } from '~/components/ui/button';
import { config } from '~/lanyard.config';
import { indexOf } from '~/org/query';
import { plural } from '~/org/text';
import type { Chart } from '~/org/types';
import { PersonLine } from './bits';
import type { Asked } from './dialogs';
import { leaveLine } from './panels';
import { useSpace } from './workspace';

/** The same company as nested lists, with the same actions as the plan. */
export function ListView({ chart, moved, frozen, onPick, onAsk, onChain }: { chart: Chart; moved?: Set<string>; frozen: boolean; onPick: (id: string) => void; onAsk: (asked: Asked) => void; onChain: (id: string) => void }) {
  return (
    <div className='scroll-quiet size-full overflow-y-auto bg-white px-4 py-6 sm:px-6'>
      <div className='mx-auto max-w-4xl'>
        <Teams chart={chart} parent='' depth={0} {...{ moved, frozen, onPick, onAsk, onChain }} />
      </div>
    </div>
  );
}

type P = Parameters<typeof ListView>[0];

function Teams({ parent, depth, ...props }: P & { parent: string; depth: number }) {
  const list = indexOf(props.chart).children.get(parent) ?? [];
  if (!list.length) return null;
  return (
    <ul className={depth ? 'mt-1 border-l-2 border-navy pl-3 sm:pl-6' : 'flex flex-col gap-6'}>
      {list.map((team) => <TeamItem key={team.id} id={team.id} depth={depth} {...props} />)}
    </ul>
  );
}

function TeamItem({ id, depth, ...props }: P & { id: string; depth: number }) {
  const { chart, moved, frozen, onPick, onAsk, onChain } = props;
  const space = useSpace();
  const [open, setOpen] = useState(true);
  const index = indexOf(chart);
  const team = chart.team[id]!;
  const seats = index.teamSeats.get(id) ?? [];
  const jobs = index.teamJobs.get(id) ?? [];
  const mayMove = space.canSheet && config.parts.sheets && !frozen;
  const Heading = depth === 0 ? 'h2' : 'h3';
  const actions = (node: string, name: string) => (
    <span className='flex shrink-0 gap-4 text-[15px] max-sm:w-full max-sm:pl-14'>
      {mayMove ? <Button look='plain' className='min-h-9 text-[15px]' onClick={() => onAsk({ what: 'move', id: node })}>Move<span className='sr-only'> {name}</span></Button> : null}
      {config.parts.chain && chart.person[node] ? <Button look='plain' className='min-h-9 text-[15px]' onClick={() => onChain(node)}><span>Way to…<span className='sr-only'> {name}</span></span></Button> : null}
    </span>
  );
  return (
    <li className={depth ? 'pt-3' : ''}>
      <div className='flex flex-wrap items-center justify-between gap-x-4 bg-fog px-3 py-1.5'>
        <Heading>
          <button type='button' aria-expanded={open} onClick={() => setOpen(!open)} className='flex min-h-11 items-center gap-3 text-left font-display text-base sm:text-lg'>
            <svg viewBox='0 0 10 10' aria-hidden='true' className={`size-2.5 shrink-0 fill-current ${open ? 'rotate-90' : ''}`}><path d='M1 0l8 5-8 5z' /></svg>
            {team.name}
          </button>
        </Heading>
        <span className='flex items-center gap-4 text-sm'>
          {plural(seats.length, 'person', 'people')}
          {mayMove ? <Button look='plain' className='min-h-9 text-[15px]' onClick={() => onAsk({ what: 'move-team', id })}>Move<span className='sr-only'> the team {team.name}</span></Button> : null}
        </span>
      </div>
      {open ? (
        <>
          <ul>
            {seats.map((seat) => (
              <li key={seat.id} className={`flex flex-wrap items-center justify-between gap-x-4 border-b border-line py-2 pr-1 pl-3 ${moved?.has(seat.personId) ? 'border-l-8 border-l-red' : ''}`}>
                <button type='button' className='min-w-0 py-0.5 text-left hover:underline' onClick={() => onPick(seat.personId)}>
                  <PersonLine chart={chart} id={seat.personId} note={[team.leadId === seat.personId ? `Leads this team${team.interim ? ', filling in' : ''}.` : '', seat.main ? '' : `Also here as ${chart.role[seat.roleId]?.title}.`, leaveLine(chart, seat.personId)].filter(Boolean).join(' ')} />
                </button>
                {actions(seat.personId, index.nameOf(seat.personId))}
              </li>
            ))}
            {jobs.map((job) => (
              <li key={job.id} className='flex flex-wrap items-center justify-between gap-x-4 border-b border-line py-2 pr-1 pl-3'>
                <button type='button' className='min-w-0 py-0.5 text-left hover:underline' onClick={() => onPick(job.id)}><PersonLine chart={chart} id={job.id} /></button>
                {actions(job.id, job.title)}
              </li>
            ))}
          </ul>
          <Teams {...props} parent={id} depth={depth + 1} />
        </>
      ) : null}
    </li>
  );
}
