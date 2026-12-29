import { Link } from '@tanstack/react-router';
import { useCallback, useRef, useState } from 'react';
import type * as React from 'react';
import { Face } from '~/components/Face';
import { cn } from '~/lib/utils';
import { indexOf } from '~/org/query';
import type { Chart } from '~/org/types';
import { useSpace } from './workspace';

/** A link to another page of the same chart. */
export function SpaceLink({ to, search, ...props }: { to: string; search?: Record<string, string> } & Omit<React.ComponentProps<'a'>, 'href'>) {
  const { base } = useSpace();
  return <Link to={`${base}/$` as '/sample/$'} params={{ _splat: to }} activeOptions={{ exact: true, includeSearch: false }} activeProps={{}} search={(search ?? {}) as never} {...props} />;
}

/** Runs something that can fail, and keeps the reason on the page. */
export function useWork() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const running = useRef(false);
  const run = useCallback(async (work: () => Promise<unknown> | unknown): Promise<boolean> => {
    if (running.current) return false;
    running.current = true;
    setBusy(true);
    setError('');
    try {
      await work();
      return true;
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Something went wrong. Try again.');
      return false;
    } finally {
      running.current = false;
      setBusy(false);
    }
  }, []);
  return { busy, error, setError, run };
}

export const Problem = ({ children }: { children?: React.ReactNode }) =>
  children ? (
    <p role='alert' className='bg-red px-3 py-2 text-base font-semibold text-white'>
      {children}
    </p>
  ) : null;

/** Face, name, and job title: how a person looks in any list. */
export function PersonLine({ chart, id, note, className, faceClass }: { chart: Chart; id: string; note?: React.ReactNode; className?: string; faceClass?: string }) {
  const { photoBase } = useSpace();
  const index = indexOf(chart);
  const person = chart.person[id];
  return (
    <span className={cn('flex min-w-0 items-center gap-3 text-left', className)}>
      {person ? (
        <Face person={person} base={photoBase} className={cn('size-11', faceClass)} />
      ) : (
        <span aria-hidden='true' className={cn('grid size-11 shrink-0 place-items-center border-2 border-dashed border-current font-display', faceClass)}>
          +
        </span>
      )}
      <span className='min-w-0'>
        <span className='block font-display text-[15px] leading-tight break-words'>{person?.name ?? 'Open job'}</span>
        <span className='block text-sm leading-snug opacity-85'>{index.titleOf(id)}</span>
        {note ? <span className='block text-sm leading-snug'>{note}</span> : null}
      </span>
    </span>
  );
}

/** People and open jobs for a select, sorted by name, told apart by title. */
export function nodeOptions(chart: Chart, without = new Set<string>()): { id: string; label: string }[] {
  const { nameOf, titleOf } = indexOf(chart);
  return [...Object.keys(chart.person), ...Object.keys(chart.job)]
    .filter((id) => !without.has(id))
    .map((id) => ({ id, label: chart.job[id] ? `Open job: ${titleOf(id)}` : `${nameOf(id)}, ${titleOf(id)}` }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

export function teamOptions(chart: Chart, without = new Set<string>()): { id: string; label: string }[] {
  const index = indexOf(chart);
  const out: { id: string; label: string }[] = [];
  const walk = (parent: string, depth: number) => {
    for (const team of index.children.get(parent) ?? []) {
      if (without.has(team.id)) continue;
      out.push({ id: team.id, label: `${'\u2003'.repeat(depth)}${team.name}` });
      walk(team.id, depth + 1);
    }
  };
  walk('', 0);
  return out;
}

export const Options = ({ items }: { items: { id: string; label: string }[] }) => (
  <>
    {items.map((item) => (
      <option key={item.id} value={item.id}>
        {item.label}
      </option>
    ))}
  </>
);

/** A page inside the workspace, with 1 heading. */
export function Page({ title, about, side, children, wide }: { title: string; about?: React.ReactNode; side?: React.ReactNode; children: React.ReactNode; wide?: boolean }) {
  return (
    <main id='main' className={cn('mx-auto w-full px-4 py-8 sm:px-6 sm:py-12', wide ? 'max-w-7xl' : 'max-w-5xl')}>
      <div className='mb-8 flex flex-wrap items-end justify-between gap-x-8 gap-y-4'>
        <div className='max-w-3xl'>
          <h1 className='display-2'>{title}</h1>
          {about ? <p className='mt-3 text-lg text-slate'>{about}</p> : null}
        </div>
        {side}
      </div>
      {children}
    </main>
  );
}
