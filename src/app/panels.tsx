import { useMemo, useState } from 'react';
import type * as React from 'react';
import { Face } from '~/components/Face';
import { Button } from '~/components/ui/button';
import { Select } from '~/components/ui/field';
import { Arrow, Close } from '~/components/ui/marks';
import { config } from '~/lanyard.config';
import type { Answer } from '~/org/ask';
import { type Step, sayChain } from '~/org/chain';
import { localTime, sayDay } from '~/org/dates';
import { indexOf } from '~/org/query';
import { type Difference, type Sheet, type SheetProblem, compare } from '~/org/sheet';
import { firstName, plural } from '~/org/text';
import type { Chart } from '~/org/types';
import { Options, PersonLine, SpaceLink, nodeOptions } from './bits';
import type { Asked } from './dialogs';
import { useSpace } from './workspace';

/** The panel next to the plan. On a phone it sits below it. */
export function Panel({ title, onClose, children, tone = 'white' }: { title: string; onClose: () => void; children: React.ReactNode; tone?: 'white' | 'yellow' | 'red' }) {
  const head = { white: 'bg-navy text-white on-dark', yellow: 'bg-yellow text-navy', red: 'bg-red text-white on-dark' }[tone];
  return (
    <aside aria-label={title} className='scroll-quiet z-20 max-h-[56%] shrink-0 overflow-y-auto border-t-2 border-navy bg-white lg:max-h-none lg:w-[23rem] lg:border-t-0 lg:border-l-2'>
      <div className={`sticky top-0 z-10 flex min-h-12 items-center justify-between gap-3 py-2 pr-2 pl-5 ${head}`}>
        <h2 className='font-display text-base leading-tight'>{title}</h2>
        <button type='button' onClick={onClose} aria-label='Close this panel' className='grid size-11 shrink-0 place-items-center hover:bg-white hover:text-navy'>
          <Close />
        </button>
      </div>
      {children}
    </aside>
  );
}

const row = 'flex w-full items-center gap-3 border-b border-line px-5 py-3 text-left hover:bg-fog';

export function PersonFacts({ chart, id, onPick }: { chart: Chart; id: string; onPick?: (id: string) => void }) {
  const index = indexOf(chart);
  const person = chart.person[id];
  const boss = index.managerOf(id);
  const dotted = index.dotted.get(id) ?? [];
  const tz = person ? index.tzOf(person) : '';
  const name = (other: string) =>
    onPick ? (
      <button type='button' className='min-h-6 text-left font-semibold underline decoration-1 underline-offset-4 hover:decoration-[3px]' onClick={() => onPick(other)}>
        {index.nameOf(other)}
      </button>
    ) : (
      index.nameOf(other)
    );
  const facts: [string, React.ReactNode][] = [
    ['Team', (index.seatsOf.get(id) ?? []).length ? (index.seatsOf.get(id) ?? []).map((seat) => {
      const role = chart.role[seat.roleId]!;
      return <span key={seat.id} className='block'>{chart.team[role.teamId]?.name}{seat.main ? '' : `, as ${role.title}`}</span>;
    }) : index.teamOf(id)?.name],
    ['Boss', boss ? name(boss) : 'Nobody'],
    ...dotted.map((line): [string, React.ReactNode] => ['Also reports to', <span key={line.id}>{name(line.to)}{line.note ? <span className='block text-sm text-slate'>{line.note}</span> : null}</span>]),
    ['Leads', (index.leads.get(id) ?? []).map((team) => <span key={team.id} className='block'>{team.name}{team.interim ? `, filling in since ${sayDay(team.interim)}` : ''}</span>)],
    ['Place', person?.place ? `${person.place}${tz ? `, ${localTime(tz)} there` : ''}` : ''],
    ['Hours', person?.hours],
    ['Here since', person?.start ? sayDay(person.start) : ''],
    ['Languages', person?.languages.join(', ')]
  ];
  return (
    <dl className='grid grid-cols-[6.5rem_1fr] gap-x-3 gap-y-2 text-[15px] leading-snug'>
      {facts.map(([label, value], i) =>
        value && (!Array.isArray(value) || value.length) ? (
          <div key={i} className='contents'>
            <dt className='text-slate'>{label}</dt>
            <dd suppressHydrationWarning>{value}</dd>
          </div>
        ) : null
      )}
    </dl>
  );
}

export function leaveLine(chart: Chart, id: string): string {
  const leave = chart.person[id]?.leave;
  if (!leave) return '';
  const cover = indexOf(chart).nameOf(leave.cover);
  return `On leave${leave.until ? ` until ${sayDay(leave.until)}` : ''}.${cover ? ` ${cover} covers.` : ''}`;
}

export function PersonPanel({ chart, id, onClose, onPick, onAsk, onChain, frozen }: { chart: Chart; id: string; onClose: () => void; onPick: (id: string) => void; onAsk: (asked: Asked) => void; onChain: (from: string) => void; frozen: boolean }) {
  const space = useSpace();
  const index = indexOf(chart);
  const person = chart.person[id];
  const job = chart.job[id];
  const reports = index.reportsOf(id);
  if (!person && !job) return null;
  const real = !space.sheet && !frozen;
  return (
    <Panel title={person ? person.name : 'Open job'} onClose={onClose}>
      <div className='flex flex-col gap-5 p-5'>
        <div className='flex gap-4'>
          {person ? <Face person={person} base={space.photoBase} pixels={240} className='size-24' alt={person.photo ? person.photoAlt || `Portrait of ${person.name}` : ''} /> : null}
          <div>
            <p className='text-lg leading-snug font-semibold text-balance'>{index.titleOf(id)}</p>
            {person && person.kind !== 'employee' ? <p className='mt-1 text-sm'>{person.kind === 'contractor' ? 'Contractor' : 'Seasonal'}</p> : null}
            {job?.since ? <p className='mt-1 text-sm text-slate'>Open since {sayDay(job.since)}</p> : null}
            {job?.note ? <p className='mt-1 text-sm'>{job.note}</p> : null}
          </div>
        </div>
        {person?.leave ? <p className='bg-yellow px-3 py-2 text-[15px] font-semibold'>{leaveLine(chart, id)}</p> : null}
        {person?.job ? <p className='text-[17px] leading-snug'>“{person.job}”</p> : null}
        {person?.ask.length ? (
          <div>
            <h3 className='mb-1.5 font-sans text-sm font-semibold text-slate'>Ask me about</h3>
            <ul className='flex flex-col gap-1 text-[15px]'>
              {person.ask.map((phrase) => (
                <li key={phrase} className='border-l-4 border-yellow pl-2.5'>{phrase}</li>
              ))}
            </ul>
          </div>
        ) : null}
        <PersonFacts chart={chart} id={id} onPick={onPick} />
        <div className='flex flex-wrap gap-2.5'>
          {person && chart === space.chart ? (
            <Button asChild size='sm'>
              <SpaceLink to={`people/${id}`}>Open the page</SpaceLink>
            </Button>
          ) : null}
          {config.parts.chain && person ? <Button size='sm' look='line' onClick={() => onChain(id)}>How do we work together?</Button> : null}
          {space.canSheet && config.parts.sheets && !frozen ? <Button size='sm' look='line' onClick={() => onAsk({ what: 'move', id })}>Move</Button> : null}
          {job && real && space.isAdmin ? (
            <>
              <Button size='sm' look='yellow' onClick={() => onAsk({ what: 'fill', id })}>Fill this job</Button>
              <Button size='sm' look='line' onClick={() => onAsk({ what: 'remove', id })}>Close it</Button>
            </>
          ) : null}
        </div>
      </div>
      {reports.length ? (
        <div className='border-t-2 border-navy'>
          <h3 className='px-5 pt-4 pb-2 font-sans text-sm font-semibold text-slate'>{plural(reports.length, 'person reports', 'people report')} to {person ? firstName(person.name) : 'this job'}</h3>
          {reports.map((other) => (
            <button key={other} type='button' className={row} onClick={() => onPick(other)}>
              <PersonLine chart={chart} id={other} />
            </button>
          ))}
        </div>
      ) : null}
    </Panel>
  );
}

export function TeamPanel({ chart, id, onClose, onPick, onPickTeam, onAsk, frozen }: { chart: Chart; id: string; onClose: () => void; onPick: (id: string) => void; onPickTeam: (id: string) => void; onAsk: (asked: Asked) => void; frozen: boolean }) {
  const space = useSpace();
  const index = indexOf(chart);
  const team = chart.team[id];
  if (!team) return null;
  const people = index.membersOf(id);
  const jobs = index.teamJobs.get(id) ?? [];
  const inside = index.children.get(id) ?? [];
  const total = new Set(index.teamsBelow(id).flatMap((below) => index.membersOf(below).map((person) => person.id))).size;
  const real = !space.sheet && !frozen;
  return (
    <Panel title={team.name} onClose={onClose}>
      <div className='flex flex-col gap-4 p-5'>
        {team.about ? <p className='text-[17px] leading-snug'>{team.about}</p> : null}
        <p className='text-[15px] text-slate'>
          {plural(total, 'person', 'people')}
          {inside.length ? ` in ${plural(index.teamsBelow(id).length, 'room')}` : ''}
          {jobs.length ? `, ${plural(jobs.length, 'open job')}` : ''}.
          {team.parentId ? ` Part of ${chart.team[team.parentId]?.name}.` : ''}
        </p>
        {team.interim ? <p className='bg-yellow px-3 py-2 text-[15px] font-semibold'>{index.nameOf(team.leadId)} has been filling in as lead since {sayDay(team.interim)}.</p> : null}
        <div className='flex flex-wrap gap-2.5'>
          {space.canSheet && config.parts.sheets && !frozen ? <Button size='sm' look='line' onClick={() => onAsk({ what: 'move-team', id })}>Move this team</Button> : null}
          {real && (space.isAdmin || (space.me.personId && team.leadId === space.me.personId)) ? <Button size='sm' look='line' onClick={() => onAsk({ what: 'team', id })}>Edit</Button> : null}
          {real && space.isAdmin ? (
            <>
              <Button size='sm' look='line' onClick={() => onAsk({ what: 'add', teamId: id })}>Add a person</Button>
              <Button size='sm' look='line' onClick={() => onAsk({ what: 'team', parentId: id })}>Add a team inside</Button>
              <Button size='sm' look='line' onClick={() => onAsk({ what: 'remove', id })}>Remove</Button>
            </>
          ) : null}
        </div>
      </div>
      <div className='border-t-2 border-navy'>
        {people.map((person) => (
          <button key={person.id} type='button' className={row} onClick={() => onPick(person.id)}>
            <PersonLine chart={chart} id={person.id} note={team.leadId === person.id ? 'Leads this team' : undefined} />
          </button>
        ))}
        {jobs.map((job) => (
          <button key={job.id} type='button' className={row} onClick={() => onPick(job.id)}>
            <PersonLine chart={chart} id={job.id} />
          </button>
        ))}
        {inside.map((child) => (
          <button key={child.id} type='button' className={`${row} justify-between font-semibold`} onClick={() => onPickTeam(child.id)}>
            {child.name}
            <Arrow className='size-4' />
          </button>
        ))}
        {!people.length && !jobs.length && !inside.length ? <p className='p-5 text-slate'>Nobody works in this room yet.</p> : null}
      </div>
    </Panel>
  );
}

export function AskPanel({ chart, question, answers, onClose, onPick }: { chart: Chart; question: string; answers: Answer[]; onClose: () => void; onPick: (id: string) => void }) {
  return (
    <Panel title={answers.length ? `${plural(answers.length, 'person', 'people')} for “${question.trim()}”` : `Nobody for “${question.trim()}” yet`} tone='yellow' onClose={onClose}>
      {answers.length ? (
        <ol>
          {answers.map((answer) => (
            <li key={answer.id}>
              <button type='button' className={`${row} items-start`} onClick={() => onPick(answer.id)}>
                <span className='flex flex-col gap-2'>
                  <PersonLine chart={chart} id={answer.id} />
                  <span className='border-l-4 border-red pl-2.5 text-[15px] leading-snug'>{answer.reason}</span>
                </span>
              </button>
            </li>
          ))}
        </ol>
      ) : (
        <p className='px-5 pt-5 text-base'>Nobody has written about this. Try a shorter word, or a word for the thing instead of the problem, like “radar” or “schedule”.</p>
      )}
      <p className='p-5 text-sm text-slate'>Rules, not AI: Lanyard looks for your words, close spellings, and a short list of related words in what people wrote about their own jobs.</p>
    </Panel>
  );
}

export function ChainPanel({ chart, from, to, steps, onFrom, onTo, onClose, onPick }: { chart: Chart; from: string; to: string; steps: Step[] | null; onFrom: (id: string) => void; onTo: (id: string) => void; onClose: () => void; onPick: (id: string) => void }) {
  const options = useMemo(() => nodeOptions(chart), [chart]);
  return (
    <Panel title='How 2 people work together' tone='red' onClose={onClose}>
      <div className='flex flex-col gap-3 p-5'>
        {([['From', from, onFrom], ['To', to, onTo]] as const).map(([label, value, set]) => (
          <label key={label} className='flex flex-col gap-1 text-sm font-semibold'>
            {label}
            <Select value={value} onChange={(event) => set(event.target.value)} className='font-normal'>
              <option value=''>Choose a person</option>
              <Options items={options} />
            </Select>
          </label>
        ))}
        <p className='text-sm text-slate'>You can also click a person on the plan.</p>
      </div>
      {from && to ? (
        <div className='border-t-2 border-navy' aria-live='polite'>
          <p className='p-5 text-lg leading-snug font-semibold text-pretty'>{sayChain(chart, from, to, steps)}</p>
          {steps?.length ? (
            <ol>
              <li>
                <button type='button' className={row} onClick={() => onPick(from)}><PersonLine chart={chart} id={from} /></button>
              </li>
              {steps.map((step) => (
                <li key={step.to}>
                  <p className='ml-9 border-l-4 border-red py-2.5 pr-5 pl-4 text-[15px] leading-snug'>{step.say}</p>
                  <button type='button' className={`${row} border-t`} onClick={() => onPick(step.to)}><PersonLine chart={chart} id={step.to} /></button>
                </li>
              ))}
            </ol>
          ) : null}
        </div>
      ) : null}
    </Panel>
  );
}

/** What a sheet would do, in the order people ask about it. */
export function DifferenceList({ before, after, diff: given, onPick }: { before: Chart; after: Chart; diff?: Difference; onPick?: (id: string) => void }) {
  const diff = given ?? compare(before, after);
  const over = diff.heavy.filter((item) => item.over);
  const more = diff.heavy.filter((item) => !item.over);
  const who = (id: string, name: string) =>
    onPick ? <button type='button' className='min-h-6 text-left font-semibold underline decoration-1 underline-offset-4 hover:decoration-[3px]' onClick={() => onPick(id)}>{name}</button> : <strong className='font-semibold'>{name}</strong>;
  const none = !diff.groups.length && !diff.bosses.length && !diff.teams.length && !diff.heavy.length && !diff.empty.length && !diff.added.length && !diff.removed.length && !diff.leaderless.length;
  const part = (title: string, children: React.ReactNode, tone = '') => (
    <section className={`border-b border-line px-5 py-4 ${tone}`}>
      <h3 className='mb-2 font-display text-[15px]'>{title}</h3>
      <ul className='flex flex-col gap-2 text-[15px] leading-snug'>{children}</ul>
    </section>
  );
  if (none) return <p className='px-5 py-4 text-[15px]'>These moves cancel each other out. Nothing would change.</p>;
  return (
    <div>
      {over.length ? part('Too many direct reports', over.map((item) => <li key={item.id}>{who(item.id, item.name)} would have {plural(item.now, 'person', 'people')} reporting to them, up from {item.before}.</li>), 'bg-yellow') : null}
      {diff.empty.length ? part('Left empty', diff.empty.map((item) => <li key={item.id}><strong className='font-semibold'>{item.name}</strong> would have nobody in it.</li>), 'bg-yellow') : null}
      {diff.leaderless.length ? part('Without a lead in the room', diff.leaderless.map((item) => <li key={item.id}><strong className='font-semibold'>{item.name}</strong> would lose its lead to another team.</li>), 'bg-yellow') : null}
      {diff.groups.length ? part(`${plural(diff.groups.length, 'team moves', 'teams move')} as a whole`, diff.groups.map((item) => <li key={item.id}><strong className='font-semibold'>{item.name}</strong>: from {item.from} into {item.to}</li>)) : null}
      {diff.bosses.length ? part(`${plural(diff.bosses.length, 'person gets', 'people get')} a new boss`, diff.bosses.map((item) => <li key={item.id}>{who(item.id, item.name)}: {item.from} → {item.to}</li>)) : null}
      {diff.teams.length ? part(`${plural(diff.teams.length, 'person changes', 'people change')} teams`, diff.teams.map((item) => <li key={item.id}>{who(item.id, item.name)}: {item.from} → {item.to}</li>)) : null}
      {more.length ? part('More people to lead', more.map((item) => <li key={item.id}>{who(item.id, item.name)}: {item.before} → {item.now} direct reports</li>)) : null}
      {diff.added.length ? part('New', diff.added.map((name) => <li key={name}>{name}</li>)) : null}
      {diff.removed.length ? part('Gone', diff.removed.map((name) => <li key={name}>{name}</li>)) : null}
    </div>
  );
}

export function SheetPanel({ before, after, sheet, problems, said, onClose, onPick }: { before: Chart; after: Chart; sheet: Sheet; problems: SheetProblem[]; said: { id: string; say: string }[]; onClose: () => void; onPick: (id: string) => void }) {
  const space = useSpace();
  const [all, setAll] = useState(false);
  const own = space.ownSheet(sheet) && sheet.status === 'open';
  return (
    <Panel title='What would change' tone='red' onClose={onClose}>
      {problems.length ? (
        <ul className='flex flex-col gap-2 bg-yellow px-5 py-4 text-[15px] font-semibold'>
          {problems.map((problem, i) => <li key={i}>{problem.say}</li>)}
        </ul>
      ) : null}
      {sheet.moves.length ? <DifferenceList before={before} after={after} onPick={onPick} /> : <p className='p-5 text-base'>This sheet is empty. Drag a person into another room, or drag a team by its name.</p>}
      {sheet.moves.length ? (
        <div className='px-5 py-4'>
          <button type='button' aria-expanded={all} className='min-h-11 text-[15px] font-semibold underline underline-offset-4' onClick={() => setAll(!all)}>
            {all ? 'Hide' : 'Show'} the {plural(sheet.moves.length, 'move')} on this sheet
          </button>
          {all ? (
            <ol className='mt-2 flex flex-col'>
              {sheet.moves.map((move) => (
                <li key={move.id} className='flex items-start justify-between gap-3 border-t border-line py-2.5 text-[15px]'>
                  <span>{said.find((item) => item.id === move.id)?.say ?? problems.find((item) => item.moveId === move.id)?.say}</span>
                  {own ? <Button look='plain' className='text-[15px]' onClick={() => space.takeBack(move.id)}>Take back</Button> : null}
                </li>
              ))}
            </ol>
          ) : null}
        </div>
      ) : null}
    </Panel>
  );
}
