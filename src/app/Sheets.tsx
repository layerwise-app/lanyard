import { useNavigate } from '@tanstack/react-router';
import { useEffect, useMemo, useState } from 'react';
import { Button } from '~/components/ui/button';
import { Input, Note } from '~/components/ui/field';
import { ratioFor } from '~/draw/view';
import { sayDay, sayTime, today } from '~/org/dates';
import { type Sheet, compare, laySheet } from '~/org/sheet';
import { listOf, plural } from '~/org/text';
import { type Result, call } from '~/server/rpc';
import { Page, Problem, SpaceLink, useWork } from './bits';
import { PlanPicture } from './PlanPicture';
import { DifferenceList } from './panels';
import { useSpace } from './workspace';

const state = (sheet: Sheet) => (sheet.status === 'scheduled' ? `Becomes real on ${sayDay(sheet.realOn)}` : sheet.status === 'real' ? `Real since ${sayDay(sheet.realOn)}` : sheet.status === 'thrown away' ? 'Thrown away' : 'Open');

function useLoaded() {
  const space = useSpace();
  const [status, setStatus] = useState<'waiting' | 'ready' | 'failed'>(space.kind === 'online' && !space.sheets.length ? 'waiting' : 'ready');
  const load = () => {
    space.loadSheets().then(() => setStatus('ready'), () => setStatus('failed'));
  };
  useEffect(load, [space.kind, space.base]);
  return { status, load };
}

export function Sheets() {
  const space = useSpace();
  const navigate = useNavigate();
  const { status, load } = useLoaded();
  const open = space.sheets.filter((sheet) => sheet.status === 'open' || sheet.status === 'scheduled');
  const done = space.sheets.filter((sheet) => sheet.status === 'real' || sheet.status === 'thrown away');
  const fresh = () => {
    space.layDown({ id: '', name: 'What-if sheet', note: '', by: 'You', byId: '', at: new Date().toISOString(), status: 'open', realOn: '', moves: [], shared: [], held: '' });
    void navigate({ to: space.base as '/' });
  };
  const row = (sheet: Sheet) => (
    <li key={sheet.id} className='border-b border-line'>
      <SpaceLink to={`sheets/${sheet.id}`} className='grid gap-x-6 gap-y-1 px-1 py-4 hover:bg-yellow sm:grid-cols-[1.6fr_1fr_1fr] sm:items-baseline'>
        <span className='font-display text-lg leading-tight break-words'>{sheet.name}</span>
        <span className='text-[15px]'>{plural(sheet.moves.length, 'move')}, by {sheet.by}</span>
        <span className={`w-fit text-[15px] font-semibold ${sheet.status === 'scheduled' ? 'bg-red px-2 text-white' : ''}`}>{state(sheet)}</span>
      </SpaceLink>
    </li>
  );
  return (
    <Page
      title='What if'
      about='A sheet lies over the plan. Move people and teams on it, see who gets a new boss, and share it. The real chart stays as it is until an admin makes the sheet real.'
      side={space.canSheet ? <Button look='red' onClick={fresh}>Start a new sheet</Button> : null}
    >
      {status === 'waiting' ? <p role='status' className='text-lg text-slate'>Getting the sheets…</p> : null}
      {status === 'failed' ? <Note tone='red' role='alert' className='flex flex-wrap items-center justify-between gap-3'>The sheets couldn’t be loaded.<Button look='dark' size='sm' onClick={load}>Try again</Button></Note> : null}
      {status === 'ready' ? (
        <>
          {open.length ? <ul className='border-t-2 border-navy'>{open.map(row)}</ul> : (
            <p className='max-w-xl border-t-2 border-navy pt-5 text-lg'>{space.canSheet ? 'No sheets yet. You can also start 1 on the plan: drag somebody into another room.' : 'Nobody has shared a sheet with you yet.'}</p>
          )}
          {done.length ? (
            <>
              <h2 className='display-3 mt-12 mb-3'>Finished</h2>
              <ul className='border-t-2 border-navy'>{done.map(row)}</ul>
            </>
          ) : null}
        </>
      ) : null}
    </Page>
  );
}

export function SheetPage({ id }: { id: string }) {
  const space = useSpace();
  const navigate = useNavigate();
  const { status } = useLoaded();
  const work = useWork();
  const sheet = space.sheets.find((item) => item.id === id);
  const [day, setDay] = useState(sheet?.realOn ?? '');
  const [ask, setAsk] = useState<'' | 'real' | 'away'>('');
  const laid = useMemo(() => (sheet ? laySheet(space.chart, sheet.moves) : null), [sheet, space.chart]);
  if (!sheet || !laid)
    return status === 'waiting' ? (
      <Page title='What if'><p role='status' className='text-lg text-slate'>Getting the sheet…</p></Page>
    ) : (
      <Page title='This sheet isn’t here.' about='It may not be shared with you, or the link may be old.'><Button asChild><SpaceLink to='sheets'>See all sheets</SpaceLink></Button></Page>
    );
  const own = space.ownSheet(sheet);
  const open = sheet.status === 'open' || sheet.status === 'scheduled';
  const stops = laid.problems.filter((problem) => problem.kind === 'stop');
  const online = space.kind === 'online';
  const diff = open ? compare(space.chart, laid.chart) : null;
  const plan = (value: string) =>
    work.run(async () => space.putSheet(await call('planSheet', { companyId: space.savedAs, sheetId: id, day: value })));
  return (
    <Page wide title={sheet.name} about={`${plural(sheet.moves.length, 'move')}, drawn by ${sheet.by} on ${sayTime(sheet.at)}. ${state(sheet)}.`}
      side={open ? <Button look='line' onClick={() => { space.layDown(sheet); void navigate({ to: space.base as '/' }); }}>Lay it on the plan</Button> : null}>
      <div className='flex flex-col gap-5'>
        {sheet.held ? <Note tone='yellow'>{sheet.held}</Note> : null}
        {laid.problems.length && open ? <Note tone='yellow'><ul className='flex flex-col gap-1 font-semibold'>{laid.problems.map((problem, i) => <li key={i}>{problem.say}</li>)}</ul></Note> : null}
        <Problem>{work.error}</Problem>
      </div>
      {sheet.status === 'real' ? (
        <div className='mt-5 flex flex-wrap items-center gap-4'><p className='text-lg'>This sheet is part of the real chart now. You can take it back in Changes.</p><Button asChild look='line'><SpaceLink to='changes'>Open Changes</SpaceLink></Button></div>
      ) : sheet.status === 'thrown away' ? (
        <p className='mt-5 text-lg'>This sheet was thrown away. The real chart never changed.</p>
      ) : (
        <div className='mt-5 grid gap-8 lg:grid-cols-[1fr_24rem]'>
          <div className='flex min-w-0 flex-col gap-8'>
            <PlanPicture chart={laid.chart} before={space.chart} ratio={ratioFor(16, 10)} base={space.photoBase} label={`The plan with the sheet “${sheet.name}” on it`} className='border-2 border-navy bg-fog' />
            {own && online && space.canSheet ? <Share key={sheet.id} sheet={sheet} /> : null}
            {!online ? <Note>To share this sheet, save the chart online with a free account. Until then it stays in this browser.</Note> : null}
            {space.isAdmin ? (
              <section className='border-t-2 border-navy pt-5'>
                <h2 className='display-3 mb-3'>Make it real</h2>
                {ask === 'real' ? (
                  <div className='bg-yellow p-4'>
                    <p className='mb-4 text-lg font-semibold'>This changes the real chart for everyone, now: {plural(diff!.bosses.length, 'person gets', 'people get')} a new boss. You can undo it in Changes.</p>
                    <div className='flex flex-wrap gap-3'>
                      <Button look='red' disabled={work.busy} onClick={() => work.run(async () => (await space.makeReal(sheet), navigate({ to: space.base as '/' })))}>{work.busy ? 'Making it real…' : 'Yes, make it real'}</Button>
                      <Button look='line' onClick={() => setAsk('')}>Not yet</Button>
                    </div>
                  </div>
                ) : sheet.status === 'scheduled' ? (
                  <div className='flex flex-wrap items-center gap-4'>
                    <p className='text-lg'>This sheet becomes real on <strong className='font-semibold'>{sayDay(sheet.realOn)}</strong>.</p>
                    <Button look='line' disabled={work.busy} onClick={() => plan('')}>Take the date off</Button>
                  </div>
                ) : (
                  <div className='flex flex-wrap items-end gap-3'>
                    <Button look='red' disabled={!sheet.moves.length || stops.length > 0} onClick={() => setAsk('real')}>Make it real now</Button>
                    {online ? (
                      <form className='flex flex-wrap items-end gap-3' onSubmit={(event) => { event.preventDefault(); void plan(day); }}>
                        <label className='text-sm font-semibold'>or on<Input type='date' required min={new Date(Date.now() + 864e5).toISOString().slice(0, 10)} value={day} onChange={(event) => setDay(event.target.value)} className='mt-1 w-44 font-normal' /></label>
                        <Button type='submit' look='line' disabled={!day || work.busy || !sheet.moves.length || stops.length > 0}>Plan the day</Button>
                      </form>
                    ) : null}
                  </div>
                )}
                {stops.length ? <p className='mt-3 text-slate'>Take back the moves that no longer fit first.</p> : null}
              </section>
            ) : null}
            {own ? (
              <section className='border-t-2 border-navy pt-5'>
                <Button look='line' disabled={work.busy} onClick={() => (ask === 'away' ? work.run(async () => (await space.throwAway(sheet), navigate({ to: `${space.base}/sheets` as '/' }))) : setAsk('away'))}>{ask === 'away' ? 'Really throw it away?' : 'Throw this sheet away'}</Button>
              </section>
            ) : null}
          </div>
          <section aria-label='What would change' className='h-fit border-2 border-navy'>
            <h2 className='on-dark bg-red px-5 py-3 font-display text-base text-white'>What would change</h2>
            {sheet.moves.length ? <DifferenceList before={space.chart} after={laid.chart} diff={diff!} /> : <p className='p-5'>This sheet is empty.</p>}
          </section>
        </div>
      )}
      {sheet.status === 'scheduled' && sheet.realOn <= today() ? <p className='mt-4 text-slate'>Reload the page to see it take effect.</p> : null}
    </Page>
  );
}

function Share({ sheet }: { sheet: Sheet }) {
  const space = useSpace();
  const work = useWork();
  const [people, setPeople] = useState<Result<'people'> | null>(null);
  const [chosen, setChosen] = useState(() => new Set(sheet.shared.map((item) => item.id)));
  const [done, setDone] = useState<Result<'shareSheet'> | null>(null);
  useEffect(() => {
    void work.run(async () => setPeople(await call('people', { companyId: space.savedAs })));
  }, []);
  return (
    <section className='border-t-2 border-navy pt-5'>
      <h2 className='display-3 mb-1'>Share it</h2>
      <p className='mb-4 text-slate'>Only the people you choose can open it. {sheet.shared.length ? `Shared with ${listOf(sheet.shared.map((item) => item.name))}.` : 'Nobody else can see it yet.'}</p>
      <Problem>{work.error}</Problem>
      {people && !people.length ? <p>Nobody else has an account in this company yet. {space.isAdmin ? <SpaceLink to='settings' className='font-semibold underline underline-offset-4'>Invite somebody</SpaceLink> : null}</p> : null}
      {people?.length ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void work.run(async () => {
              const result = await call('shareSheet', { companyId: space.savedAs, sheetId: sheet.id, memberIds: [...chosen] });
              setDone(result);
              space.putSheet(result.sheet);
            });
          }}
        >
          <ul className='mb-4 grid gap-x-6 sm:grid-cols-2'>
            {people.map((person) => (
              <li key={person.id}>
                <label className='flex min-h-11 items-center gap-3 border-b border-line'>
                  <input type='checkbox' className='size-5 accent-navy' checked={chosen.has(person.id)} onChange={(event) => { const next = new Set(chosen); if (event.target.checked) next.add(person.id); else next.delete(person.id); setChosen(next); setDone(null); }} />
                  <span>{person.name} <span className='text-slate'>({person.role})</span></span>
                </label>
              </li>
            ))}
          </ul>
          <Button type='submit' disabled={work.busy}>{work.busy ? 'Saving…' : 'Save who sees it'}</Button>
        </form>
      ) : null}
      {done ? (
        <Note tone='yellow' role='status' className='mt-4'>
          <p className='font-semibold'>{done.sheet.shared.length ? `Shared with ${listOf(done.sheet.shared.map((item) => item.name))}.` : 'Nobody else can open it now.'}</p>
          {done.mails.map((mail) => <p key={mail.name}>{mail.sent ? `${mail.name} got an email with the link.` : `${mail.name} got no email. ${mail.why}`}</p>)}
          {done.mails.some((mail) => !mail.sent) ? <CopyLink url={done.url} /> : null}
        </Note>
      ) : null}
    </section>
  );
}

export function CopyLink({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className='mt-3 flex gap-2'>
      <Input readOnly aria-label='Link' value={url} onFocus={(event) => event.currentTarget.select()} />
      <Button onClick={() => navigator.clipboard.writeText(url).then(() => setCopied(true), () => setCopied(false))}>{copied ? 'Copied' : 'Copy'}</Button>
    </div>
  );
}
