import { useNavigate } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import type * as React from 'react';
import { Button } from '~/components/ui/button';
import { Field, Input, Note, Select } from '~/components/ui/field';
import { config } from '~/lanyard.config';
import { localTime, sayDay } from '~/org/dates';
import { plural } from '~/org/text';
import { type Level, type MemberRole, companyOf, fieldKeys, fieldNames } from '~/org/types';
import { levelOf } from '~/org/visibility';
import { type Result, call } from '~/server/rpc';
import { Options, Page, Problem, SpaceLink, nodeOptions, teamOptions, useWork } from './bits';
import { localStore } from './local';
import { CopyLink } from './Sheets';
import { useSpace } from './workspace';

const Part = ({ title, about, children }: { title: string; about?: React.ReactNode; children: React.ReactNode }) => (
  <section className='grid gap-x-10 gap-y-4 border-t-2 border-navy py-8 md:grid-cols-[16rem_1fr]'>
    <div><h2 className='display-3'>{title}</h2>{about ? <p className='mt-2 text-[15px] text-slate'>{about}</p> : null}</div>
    <div className='flex min-w-0 flex-col gap-5'>{children}</div>
  </section>
);

export function Settings() {
  const space = useSpace();
  const online = space.kind === 'online';
  return (
    <Page title='Settings'>
      {space.isAdmin ? <><Company /><Levels /></> : null}
      {online && space.isAdmin ? <><Members />{config.parts.outsideLinks ? <Links /> : null}</> : null}
      {!online ? (
        <Part title='Sharing' about='Accounts are free. The chart in this browser comes along.'>
          <p className='text-lg'>This chart lives in this browser. Make an account to open it anywhere, invite people, and give a link to someone outside.</p>
          <Button asChild className='self-start'><a href='/sign-up'>Make an account</a></Button>
        </Part>
      ) : null}
      <Leave />
    </Page>
  );
}

function Company() {
  const space = useSpace();
  const work = useWork();
  const company = companyOf(space.chart);
  const [name, setName] = useState(company.name);
  const [places, setPlaces] = useState(company.places);
  const [saved, setSaved] = useState(false);
  const zones = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : [];
  return (
    <Part title='Company' about='Places give everyone’s page the right local time.'>
      <form className='flex flex-col gap-5' onChange={() => setSaved(false)} onSubmit={(event) => { event.preventDefault(); void work.run(() => space.commit([{ op: 'editCompany', name, places }])).then(setSaved); }}>
        <Field label='Name'>{(p) => <Input {...p} required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />}</Field>
        <fieldset className='flex flex-col gap-3'>
          <legend className='mb-1.5 text-sm font-semibold'>Places and their time zones</legend>
          {places.map((place, i) => (
            <div key={i} className='grid gap-2 sm:grid-cols-[1fr_1fr_auto]'>
              <Input aria-label='Place' maxLength={80} value={place.name} onChange={(e) => setPlaces(places.map((item, j) => (j === i ? { ...item, name: e.target.value } : item)))} />
              <Select aria-label={`Time zone of ${place.name || 'this place'}`} value={place.tz} onChange={(e) => setPlaces(places.map((item, j) => (j === i ? { ...item, tz: e.target.value } : item)))}>
                <option value=''>No time zone</option>
                {place.tz && !zones.includes(place.tz) ? <option>{place.tz}</option> : null}
                {zones.map((zone) => <option key={zone} value={zone}>{zone.replaceAll('_', ' ')}</option>)}
              </Select>
              <Button look='plain' onClick={() => { setSaved(false); setPlaces(places.filter((_, j) => j !== i)); }}>Remove</Button>
              {place.tz ? <p className='-mt-1 text-sm text-slate sm:col-span-3' suppressHydrationWarning>It is {localTime(place.tz)} there.</p> : null}
            </div>
          ))}
          <Button look='line' size='sm' className='self-start' onClick={() => { setSaved(false); setPlaces([...places, { name: '', tz: Intl.DateTimeFormat().resolvedOptions().timeZone }]); }}>Add a place</Button>
        </fieldset>
        <Problem>{work.error}</Problem>
        <div className='flex items-center gap-4'><Button type='submit' disabled={work.busy}>{work.busy ? 'Saving…' : 'Save the company'}</Button><span role='status'>{saved ? 'Saved.' : ''}</span></div>
      </form>
    </Part>
  );
}

const levels: [Level, string][] = [['everyone', 'Everyone'], ['managers', 'Their managers'], ['admins', 'Admins']];

function Levels() {
  const space = useSpace();
  const work = useWork();
  return (
    <Part title='Who sees what' about='“Their managers” means everyone above a person in the chart, the person, and admins. The server leaves out what somebody may not see.'>
      <Problem>{work.error}</Problem>
      <ul className='border-t border-line'>
        {fieldKeys.map((field) => (
          <li key={field} className='flex flex-wrap items-center justify-between gap-3 border-b border-line py-2'>
            <span className='font-semibold' id={`level-${field}`}>{fieldNames[field]}</span>
            <Select aria-labelledby={`level-${field}`} className='w-48' disabled={work.busy} value={levelOf(space.chart, field)} onChange={(event) => work.run(() => space.commit([{ op: 'setLevel', field, level: event.target.value as Level }]))}>
              {levels.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </Select>
          </li>
        ))}
      </ul>
      {space.kind !== 'online' ? <p className='text-[15px] text-slate'>These take effect once the chart is online and other people can open it.</p> : null}
    </Part>
  );
}

const roleNames: Record<MemberRole, string> = { admin: 'Admin', manager: 'Manager', member: 'Member' };
const RoleOptions = () => <>{(Object.keys(roleNames) as MemberRole[]).map((role) => <option key={role} value={role}>{roleNames[role]}</option>)}</>;

function Members() {
  const space = useSpace();
  const companyId = space.savedAs;
  const work = useWork();
  const [data, setData] = useState<Result<'members'> | null>(null);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<MemberRole>('member');
  const [sent, setSent] = useState<Result<'invite'> | null>(null);
  const load = async () => setData(await call('members', { companyId }));
  useEffect(() => void work.run(load), [companyId]);
  const people = nodeOptions(space.chart, new Set(Object.keys(space.chart.job)));
  return (
    <Part title='Accounts' about='Members read and change their own page. Managers also see their own team’s details and draw what-if sheets. Admins do everything.'>
      <form className='grid items-end gap-3 sm:grid-cols-[1fr_9rem_auto]' onSubmit={(event) => { event.preventDefault(); void work.run(async () => { setSent(await call('invite', { companyId, email, role })); setEmail(''); await load(); }); }}>
        <Field label='Invite by email'>{(p) => <Input {...p} type='email' required value={email} onChange={(e) => setEmail(e.target.value)} />}</Field>
        <Field label='As'>{(p) => <Select {...p} value={role} onChange={(e) => setRole(e.target.value as MemberRole)}><RoleOptions /></Select>}</Field>
        <Button type='submit' disabled={work.busy}>Invite</Button>
      </form>
      <Problem>{work.error}</Problem>
      {sent ? (
        <Note tone='yellow' role='status'>
          <p className='font-semibold'>{sent.sent ? `The invitation is on its way to ${sent.email}.` : `The invitation for ${sent.email} is ready, but no email went out. ${sent.why}`}</p>
          <p>It works 1 time and for {config.limits.invitationDays} days.</p>
          <CopyLink url={sent.url} />
        </Note>
      ) : null}
      {!data && !work.error ? <p role='status' className='text-slate'>Getting the accounts…</p> : null}
      <ul className='border-t border-line'>
        {data?.members.map((member) => (
          <li key={member.id} className='grid gap-3 border-b border-line py-3 sm:grid-cols-[1fr_8.5rem_1fr_auto] sm:items-center'>
            <span className='min-w-0'><strong className='block font-semibold'>{member.name}{member.id === space.me.memberId ? ' (you)' : ''}</strong><span className='block text-sm break-all text-slate'>{member.email}</span></span>
            <Select aria-label={`Role of ${member.name}`} disabled={work.busy} value={member.role} onChange={(e) => work.run(async () => { await call('setMember', { companyId, memberId: member.id, role: e.target.value as MemberRole }); await Promise.all([load(), space.refresh()]); })}><RoleOptions /></Select>
            <Select aria-label={`Who ${member.name} is in the chart`} disabled={work.busy} value={member.personId} onChange={(e) => work.run(async () => { await call('setMember', { companyId, memberId: member.id, personId: e.target.value }); await Promise.all([load(), space.refresh()]); })}><option value=''>Not in the chart</option><Options items={people} /></Select>
            {member.id !== space.me.memberId ? <Button look='plain' disabled={work.busy} onClick={() => work.run(async () => { await call('removeMember', { companyId, memberId: member.id }); await load(); })}>Remove<span className='sr-only'> {member.name}</span></Button> : <span />}
          </li>
        ))}
        {data?.invitations.map((item) => (
          <li key={item.id} className='flex flex-wrap items-center justify-between gap-3 border-b border-line py-3'>
            <span><strong className='font-semibold break-all'>{item.email}</strong><span className='block text-sm text-slate'>Invited as {roleNames[item.role].toLowerCase()}, until {sayDay(item.expiresAt.slice(0, 10))}</span></span>
            <Button look='plain' disabled={work.busy} onClick={() => work.run(async () => { await call('cancelInvitation', { companyId, id: item.id }); await load(); })}>Cancel the invitation</Button>
          </li>
        ))}
      </ul>
    </Part>
  );
}

function Links() {
  const space = useSpace();
  const companyId = space.savedAs;
  const work = useWork();
  const [links, setLinks] = useState<Result<'links'> | null>(null);
  const [name, setName] = useState('');
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const load = async () => setLinks(await call('links', { companyId }));
  useEffect(() => void work.run(load), [companyId]);
  return (
    <Part title='Links for outsiders' about='Whoever has the link sees names, job titles, and the teams you choose. No portraits, no contact details, and search engines stay out.'>
      <Problem>{work.error}</Problem>
      <ul>
        {links?.map((link) => (
          <li key={link.id} className='border-t border-line py-4 last:border-b'>
            <div className='flex flex-wrap items-center justify-between gap-3'>
              <span><strong className='font-semibold'>{link.name}</strong><span className='block text-sm text-slate'>{plural(link.teams.filter((id) => space.chart.team[id]).length, 'team')}. {link.on ? 'Anyone with the link can open it.' : 'Turned off: nobody can open it.'}</span></span>
              <span className='flex gap-5'>
                <Button look='plain' disabled={work.busy} onClick={() => work.run(async () => { await call('setLink', { companyId, id: link.id, on: !link.on }); await load(); })}>{link.on ? 'Turn off' : 'Turn on'}</Button>
                <Button look='plain' disabled={work.busy} onClick={() => work.run(async () => { await call('deleteLink', { companyId, id: link.id }); await load(); })}>Delete</Button>
              </span>
            </div>
            {link.on ? <CopyLink url={link.url} /> : null}
          </li>
        ))}
      </ul>
      <form className='flex flex-col gap-4 bg-fog p-4' onSubmit={(event) => { event.preventDefault(); void work.run(async () => { await call('makeLink', { companyId, name, teams: [...chosen] }); setName(''); setChosen(new Set()); await load(); }); }}>
        <Field label='Who is this link for?'>{(p) => <Input {...p} required maxLength={80} placeholder='Harbor authority' value={name} onChange={(e) => setName(e.target.value)} />}</Field>
        <fieldset>
          <legend className='mb-1.5 text-sm font-semibold'>Teams to show</legend>
          <div className='scroll-quiet max-h-64 overflow-y-auto border-2 border-navy bg-white px-3 py-1'>
            {teamOptions(space.chart).map((team) => (
              <label key={team.id} className='flex min-h-10 items-center gap-3 whitespace-pre-wrap'><input type='checkbox' className='size-5 shrink-0 accent-navy' checked={chosen.has(team.id)} onChange={(e) => { const next = new Set(chosen); if (e.target.checked) next.add(team.id); else next.delete(team.id); setChosen(next); }} />{team.label}</label>
            ))}
          </div>
        </fieldset>
        <Button type='submit' className='self-start' disabled={!chosen.size || work.busy}>Make the link</Button>
      </form>
    </Part>
  );
}

function Leave() {
  const space = useSpace();
  const navigate = useNavigate();
  const work = useWork();
  const [name, setName] = useState('');
  const online = space.kind === 'online';
  const company = companyOf(space.chart).name;
  if (space.kind === 'sample')
    return (
      <Part title='Start over'>
        <p>Puts Tolliver Ferries back the way it was. Your changes to this sample are forgotten.</p>
        <Button look='line' className='self-start' disabled={work.busy} onClick={() => work.run(async () => (space.layDown(null), await localStore('sample').reset(), navigate({ to: '/sample/$', params: { _splat: '' } })))}>Reset the sample</Button>
      </Part>
    );
  if (online && !space.isAdmin)
    return (
      <Part title='Leave'>
        <p>You will no longer be able to open {company}.</p>
        <Problem>{work.error}</Problem>
        <Button look='line' className='self-start' disabled={work.busy} onClick={() => work.run(async () => { await call('removeMember', { companyId: space.savedAs, memberId: space.me.memberId }); await navigate({ to: '/dashboard' }); })}>Leave this company</Button>
      </Part>
    );
  return (
    <Part title='Delete' about='This can’t be undone.'>
      <p>{online ? 'Deletes the chart, its history, sheets, portraits, and links for everyone.' : 'Removes the chart from this browser.'} <SpaceLink to='' className='underline underline-offset-4'>Export it first</SpaceLink> if you may need it.</p>
      <form className='flex flex-wrap items-end gap-3' onSubmit={(event) => {
        event.preventDefault();
        void work.run(async () => {
          if (online) await call('deleteCompany', { companyId: space.savedAs, name });
          else await localStore('mine').reset();
          await navigate({ to: online ? '/dashboard' : '/' });
        });
      }}>
        <Field label={`Type “${company}” to delete it`} className='min-w-0 flex-1 basis-64'>{(p) => <Input {...p} value={name} onChange={(e) => setName(e.target.value)} />}</Field>
        <Button type='submit' look='red' disabled={name.trim() !== company || work.busy}>Delete for good</Button>
      </form>
      <Problem>{work.error}</Problem>
    </Part>
  );
}
