import { Link, useNavigate } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import type * as React from 'react';
import { LogoMark } from '~/components/Logo';
import { Button } from '~/components/ui/button';
import { config } from '~/lanyard.config';
import { authClient, useSession } from '~/lib/auth-client';
import { companyOf } from '~/org/types';
import { call } from '~/server/rpc';
import { Changes } from './Changes';
import { type ChartSearch, ChartView } from './ChartView';
import { Import } from './Import';
import { NewHere } from './NewHere';
import { People } from './People';
import { PersonPage } from './PersonPage';
import { Settings } from './Settings';
import { SheetPage, Sheets } from './Sheets';
import { Page, Problem, SpaceLink, useWork } from './bits';
import { saveOnline } from './keep';
import { localStore } from './local';
import { useSpace } from './workspace';

/** All the pages of a chart, wherever it lives. */
export function SpacePages({ path, search }: { path: string; search: Record<string, string | undefined> }) {
  const space = useSpace();
  const [part = '', id = ''] = path.replace(/\/$/, '').split('/');
  const outside = space.kind === 'outside';
  if (space.status === 'waiting')
    return (
      <Frame part={part}>
        <div role='status' className='grid flex-1 place-items-center bg-fog p-6'><p className='display-3'>Opening your chart…</p></div>
      </Frame>
    );
  if (part === '')
    return (
      <Frame part='' full={space.status !== 'empty'}>
        {space.kind === 'mine' && space.status === 'empty' ? <Start /> : <ChartView key={space.base} search={search as ChartSearch} />}
      </Frame>
    );
  let page: React.ReactNode = null;
  if (part === 'people') page = id ? <PersonPage key={id} id={id} /> : <People search={search} />;
  else if (outside) page = null;
  else if (part === 'new' && config.parts.newHere) page = <NewHere />;
  else if (part === 'sheets' && config.parts.sheets) page = id ? <SheetPage key={id} id={id} /> : <Sheets />;
  else if (part === 'changes' && config.parts.history) page = <Changes />;
  else if (part === 'settings') page = <Settings />;
  else if (part === 'import' && space.isAdmin) page = <Import />;
  return (
    <Frame part={part}>
      {page ?? (
        <Page title='There’s no such page.' about={part === 'import' ? 'Only an admin can import a list.' : 'The address may be old or mistyped.'}>
          <Button asChild><SpaceLink to=''>Go to the plan</SpaceLink></Button>
        </Page>
      )}
    </Frame>
  );
}

function Frame({ part, full, children }: { part: string; full?: boolean; children: React.ReactNode }) {
  const space = useSpace();
  const nav = useRef<HTMLElement>(null);
  // On a phone the tabs scroll sideways; the current one stays in sight.
  useEffect(() => {
    const now = nav.current?.querySelector<HTMLElement>('[aria-current=page]');
    if (now && nav.current) nav.current.scrollLeft = now.offsetLeft - nav.current.clientWidth / 2 + now.offsetWidth / 2;
  }, [part]);
  const outside = space.kind === 'outside';
  const tabs: [string, string][] = [
    ['', 'Chart'],
    ['people', 'People'],
    ...(outside
      ? []
      : ([
          ...(config.parts.newHere ? [['new', 'New here']] : []),
          ...(config.parts.sheets ? [['sheets', 'What if']] : []),
          ...(config.parts.history ? [['changes', 'Changes']] : []),
          ...(space.isAdmin ? [['import', 'Import']] : []),
          ['settings', 'Settings']
        ] as [string, string][]))
  ];
  return (
    <div className={`flex flex-col ${full ? 'h-dvh min-h-[30rem]' : 'min-h-dvh'}`}>
      <a href='#main' className='sr-only z-50 bg-yellow p-3 font-semibold focus:not-sr-only focus:absolute'>Skip to the page</a>
      <header className='on-dark no-print bg-navy text-white'>
        <div className='flex flex-wrap items-center gap-x-5'>
          <Link to='/' aria-label={`${config.name}, home`} className='flex h-14 items-center pl-4 sm:pl-5'><LogoMark className='size-8' /></Link>
          <p className='min-w-0 flex-1 truncate font-display text-base sm:flex-none sm:text-lg'>{companyOf(space.chart).name || 'Your chart'}</p>
          <div className='order-last w-full sm:order-none sm:w-auto sm:flex-1'>
            <nav ref={nav} aria-label='This company' className='flex overflow-x-auto [scrollbar-width:none]'>
              {tabs.map(([to, label]) => (
                <SpaceLink key={to} to={to} aria-current={part === to ? 'page' : undefined} className='flex min-h-11 shrink-0 items-center px-3 text-[15px] font-semibold underline-offset-4 hover:underline focus-visible:-outline-offset-4 aria-[current=page]:bg-white aria-[current=page]:text-navy aria-[current=page]:no-underline sm:min-h-14 sm:px-3.5'>
                  {label}
                </SpaceLink>
              ))}
            </nav>
          </div>
          <div className='pr-3 sm:pr-4'><Account /></div>
        </div>
      </header>
      {space.trouble ? <p role='alert' className='bg-red px-5 py-2 font-semibold text-white'>{space.trouble}</p> : null}
      {full ? <main id='main' className='flex min-h-0 flex-1 flex-col'>{children}</main> : <div className='flex flex-1 flex-col'>{children}</div>}
      <p className={`no-print px-4 text-[13px] sm:px-6 ${full ? 'border-t border-line py-1 text-right' : 'border-t border-line py-5'}`}>
        <a href='https://layerwise.app' target='_blank' rel='noopener' className='underline-offset-4 hover:underline'>Powered by Layerwise</a>
      </p>
    </div>
  );
}

function Account() {
  const space = useSpace();
  const { data } = useSession();
  const navigate = useNavigate();
  const work = useWork();
  if (space.kind === 'outside') return null;
  if (space.kind === 'online')
    return <Button asChild look='dark' size='sm'><Link to='/dashboard'>Companies</Link></Button>;
  if (space.kind === 'sample')
    return <Button asChild look='yellow' size='sm'><Link to='/chart/$' params={{ _splat: '' }}>Make your own</Link></Button>;
  if (space.savedAs && data) return <Button asChild look='yellow' size='sm'><Link to='/dashboard/$companyId/$' params={{ companyId: space.savedAs, _splat: '' }}>Open the online copy</Link></Button>;
  if (space.status !== 'ready') return null;
  if (!data) return <Button asChild look='yellow' size='sm'><Link to='/sign-up'>Save online</Link></Button>;
  return (
    <Button look={work.error ? 'red' : 'yellow'} size='sm' disabled={work.busy} title={work.error} onClick={() => work.run(async () => {
      const companyId = await saveOnline(localStore('mine'));
      await navigate({ to: '/dashboard/$companyId/$', params: { companyId, _splat: '' } });
    })}>{work.busy ? 'Saving…' : work.error ? 'Not saved. Try again' : 'Save online'}</Button>
  );
}

/** The first visit to /chart: 3 ways to begin. */
function Start() {
  const navigate = useNavigate();
  const work = useWork();
  const [name, setName] = useState('');
  return (
    <div className='grid flex-1 bg-yellow lg:grid-cols-[1.4fr_1fr]'>
      <div className='flex flex-col items-start justify-center gap-6 px-5 py-10 sm:px-10'>
        <h1 className='display-1 max-w-[11ch]'>Paste your list.</h1>
        <p className='max-w-lg text-xl'>Copy the names from your spreadsheet, with job titles, teams, and bosses if you have them. You’ll see every problem before anything is saved, and it all stays in this browser.</p>
        <Button asChild size='lg'><SpaceLink to='import'>Paste or open a list</SpaceLink></Button>
      </div>
      <div className='flex flex-col justify-center gap-8 border-navy bg-white px-5 py-10 max-lg:border-t-2 sm:px-10 lg:border-l-2'>
        <form className='flex flex-col gap-3' onSubmit={(event) => {
          event.preventDefault();
          void work.run(async () => {
            const { emptyChart } = await import('~/org/types');
            await localStore('mine').start(emptyChart(name.trim() || 'My company'), `Started ${name.trim() || 'My company'}`);
          });
        }}>
          <h2 className='display-3'><label htmlFor='company'>Or start with an empty deck</label></h2>
          <div className='flex gap-2'>
            <input id='company' placeholder='Company name' maxLength={80} value={name} onChange={(event) => setName(event.target.value)} className='min-h-11 min-w-0 flex-1 border-2 border-navy px-3 placeholder:text-slate' />
            <Button type='submit' look='line'>Start</Button>
          </div>
          <Problem>{work.error}</Problem>
        </form>
        {config.parts.templates ? <div className='border-t-2 border-navy pt-6'><h2 className='display-3 mb-3'>Or fill in a template</h2><Button look='line' onClick={() => navigate({ to: '/templates' })}>See 5 templates</Button></div> : null}
        <div className='border-t-2 border-navy pt-6'><h2 className='display-3 mb-3'>Just looking?</h2><Link to='/sample/$' params={{ _splat: '' }} className='text-lg font-semibold underline underline-offset-4'>Walk around Tolliver Ferries</Link></div>
      </div>
    </div>
  );
}

/** Asks for the code that confirms the address, wherever it is missing. */
export function ConfirmEmail({ email, onDone }: { email: string; onDone: () => void }) {
  const work = useWork();
  const [code, setCode] = useState('');
  const [note, setNote] = useState('');
  return (
    <section className='mb-8 bg-yellow p-5'>
      <h2 className='display-3'>Confirm your email address</h2>
      <p className='mt-1 mb-4 max-w-2xl'>We sent a 6-digit code to {email}. You can go on without it, but Lanyard only emails invitations for you once the address is confirmed.</p>
      <form className='flex flex-wrap items-end gap-3' onSubmit={(event) => {
        event.preventDefault();
        void work.run(async () => {
          const { error } = await authClient.emailOtp.verifyEmail({ email, otp: code.trim() });
          if (error) throw new Error('This code doesn’t match or is older than 5 minutes. Ask for a new one.');
          onDone();
        });
      }}>
        <label className='text-sm font-semibold'>Code<input inputMode='numeric' autoComplete='one-time-code' required maxLength={6} pattern='[0-9]{6}' value={code} onChange={(event) => setCode(event.target.value)} className='mt-1.5 block min-h-11 w-40 border-2 border-navy bg-white px-3 text-lg tracking-widest' /></label>
        <Button type='submit' disabled={work.busy}>Confirm</Button>
        <Button look='plain' className='min-h-11' disabled={work.busy} onClick={() => work.run(async () => {
          const { sent, why } = await call('sendConfirmation', {});
          if (!sent) throw new Error(why);
          setNote('A new code is on its way.');
        })}>Send a new code</Button>
      </form>
      <div className='mt-3' role='status'>{note}</div>
      <Problem>{work.error}</Problem>
    </section>
  );
}
