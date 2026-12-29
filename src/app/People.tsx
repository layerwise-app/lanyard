import { useNavigate } from '@tanstack/react-router';
import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { Face } from '~/components/Face';
import { Button } from '~/components/ui/button';
import { Input, Select } from '~/components/ui/field';
import { config } from '~/lanyard.config';
import { indexOf } from '~/org/query';
import { type Filters, searchPeople } from '~/org/search';
import { plural } from '~/org/text';
import type { PersonKind } from '~/org/types';
import { Options, Page, SpaceLink, teamOptions } from './bits';
import { type Asked, Dialogs } from './dialogs';
import { useSpace } from './workspace';

const kinds: Record<PersonKind, string> = { employee: 'Employees', contractor: 'Contractors', seasonal: 'Seasonal' };
const pageSize = 120;

export function People({ search }: { search: Record<string, string | undefined> }) {
  const space = useSpace();
  const { chart } = space;
  const navigate = useNavigate();
  const [q, setQ] = useState(search.q ?? '');
  const [asked, setAsked] = useState<Asked>(null);
  const [shown, setShown] = useState(pageSize);
  const filters: Filters = { team: search.team, place: search.place, kind: search.kind as PersonKind | undefined, language: search.language };
  const set = (next: Record<string, string | undefined>) => {
    setShown(pageSize);
    const all = { ...filters, q, ...next };
    void navigate({ to: '.', search: Object.fromEntries(Object.entries(all).filter(([, value]) => value)) as never, replace: true, resetScroll: false });
  };
  useEffect(() => {
    if (q === (search.q ?? '')) return;
    const timer = window.setTimeout(() => set({ q }), 300);
    return () => window.clearTimeout(timer);
  }, [q]);

  const typed = useDeferredValue(q);
  const list = useMemo(() => searchPeople(chart, { ...filters, q: typed }), [chart, typed, search.team, search.place, search.kind, search.language]);
  const index = indexOf(chart);
  const { places, languages, present } = useMemo(() => {
    const all = Object.values(chart.person);
    const unique = (items: string[]) => [...new Set(items.filter(Boolean))].sort((a, b) => a.localeCompare(b));
    return { places: unique(all.map((p) => p.place)), languages: unique(all.flatMap((p) => p.languages)), present: new Set(all.map((p) => p.kind)) };
  }, [chart]);
  const filtered = Boolean(q || filters.team || filters.place || filters.kind || filters.language);
  const total = Object.keys(chart.person).length;

  return (
    <Page
      wide
      title='People'
      side={space.isAdmin ? <Button look='line' onClick={() => setAsked({ what: 'add' })}>Add a person</Button> : null}
    >
      <form role='search' className='grid grid-cols-2 gap-3 lg:grid-cols-[2fr_1fr_1fr_1fr_1fr]' onSubmit={(event) => event.preventDefault()}>
        <label className='col-span-2 text-sm font-semibold lg:col-span-1'>
          Name, job, or team
          <Input className='mt-1.5 font-normal' type='search' value={q} placeholder='Try a first name or “deckhand”' onChange={(event) => setQ(event.target.value)} />
        </label>
        <label className='text-sm font-semibold'>
          Team
          <Select className='mt-1.5 font-normal' value={filters.team ?? ''} onChange={(event) => set({ team: event.target.value })}>
            <option value=''>Every team</option>
            <Options items={teamOptions(chart)} />
          </Select>
        </label>
        {places.length ? (
          <label className='text-sm font-semibold'>
            Place
            <Select className='mt-1.5 font-normal' value={filters.place ?? ''} onChange={(event) => set({ place: event.target.value })}>
              <option value=''>Every place</option>
              {places.map((place) => <option key={place}>{place}</option>)}
            </Select>
          </label>
        ) : null}
        {languages.length ? (
          <label className='text-sm font-semibold'>
            Language
            <Select className='mt-1.5 font-normal' value={filters.language ?? ''} onChange={(event) => set({ language: event.target.value })}>
              <option value=''>Every language</option>
              {languages.map((language) => <option key={language}>{language}</option>)}
            </Select>
          </label>
        ) : null}
        {present.size > 1 ? (
          <label className='text-sm font-semibold'>
            Kind
            <Select className='mt-1.5 font-normal' value={filters.kind ?? ''} onChange={(event) => set({ kind: event.target.value })}>
              <option value=''>Everyone</option>
              {(Object.keys(kinds) as PersonKind[]).filter((kind) => present.has(kind)).map((kind) => <option key={kind} value={kind}>{kinds[kind]}</option>)}
            </Select>
          </label>
        ) : null}
      </form>
      <div className='mt-6 flex min-h-11 flex-wrap items-center justify-between gap-3 border-b-2 border-navy pb-2'>
        <p role='status' className='font-semibold'>{filtered ? `${plural(list.length, 'person', 'people')} of ${total.toLocaleString('en-US')}` : plural(total, 'person', 'people')}</p>
        {filtered ? (
          <Button look='plain' onClick={() => { setQ(''); void navigate({ to: '.', search: {} as never, replace: true, resetScroll: false }); }}>Clear all filters</Button>
        ) : null}
      </div>
      {list.length ? (
        <ul>
          {list.slice(0, shown).map((person) => (
            <li key={person.id} className='border-b border-line'>
              <SpaceLink to={`people/${person.id}`} className='group grid grid-cols-[4rem_1fr] items-center gap-x-4 gap-y-1 py-2.5 hover:bg-yellow sm:grid-cols-[4rem_1.1fr_1.1fr_1fr] sm:pr-3'>
                <Face person={person} base={space.photoBase} className='size-16 max-sm:row-span-2' />
                <span className='font-display text-base leading-tight break-words max-sm:self-end sm:text-lg'>{person.name}</span>
                <span className='text-[15px] leading-snug max-sm:col-start-2 max-sm:self-start'>
                  {index.titleOf(person.id)}
                  <span className='block text-slate group-hover:text-navy'>{index.teamOf(person.id)?.name}{person.leave ? ', on leave' : ''}</span>
                </span>
                <span className='text-[15px] leading-snug text-slate group-hover:text-navy max-sm:hidden'>
                  {person.ask.length ? <>Ask about {person.ask.slice(0, 2).join(', ')}</> : person.place}
                </span>
              </SpaceLink>
            </li>
          ))}
        </ul>
      ) : (
        <div className='max-w-xl py-10'>
          <h2 className='display-3'>{total ? 'Nobody matches.' : 'No people yet.'}</h2>
          <p className='mt-2 text-lg text-slate'>
            {!total ? 'Paste a list and everyone in it shows up here.' : config.parts.ask && q ? 'Looking for somebody who knows about something? “Who do I ask” on the plan reads what people wrote about their jobs.' : 'Take away 1 of the filters.'}
          </p>
          {total && config.parts.ask && q ? (
            <Button asChild className='mt-5'><SpaceLink to='' search={{ ask: q }}>Ask the plan about “{q}”</SpaceLink></Button>
          ) : null}
        </div>
      )}
      {list.length > shown ? <Button look='line' className='mt-6' onClick={() => setShown(shown + pageSize * 2)}>Show {Math.min(pageSize * 2, list.length - shown)} more</Button> : null}
      <Dialogs asked={asked} onClose={() => setAsked(null)} chart={chart} onDone={(id) => navigate({ to: `${space.base}/people/${id}` as '/' })} />
    </Page>
  );
}
