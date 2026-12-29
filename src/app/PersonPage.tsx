import { useNavigate } from '@tanstack/react-router';
import { Suspense, lazy, useState } from 'react';
import type * as React from 'react';
import { Face } from '~/components/Face';
import { Button } from '~/components/ui/button';
import { Dialog } from '~/components/ui/dialog';
import { Field, Input, Select, Textarea } from '~/components/ui/field';
import { config } from '~/lanyard.config';
import { sayBirthday, readBirthday } from '~/org/dates';
import type { Op } from '~/org/ops';
import { indexOf } from '~/org/query';
import { firstName, plural } from '~/org/text';
import { type FieldKey, type Person, type PersonKind, companyOf } from '~/org/types';
import { hiddenFields, levelOf } from '~/org/visibility';
import { Options, Page, PersonLine, Problem, SpaceLink, nodeOptions, useWork } from './bits';
import { type Asked, Dialogs } from './dialogs';
import { PersonFacts, leaveLine } from './panels';
import { useSpace } from './workspace';

const PhotoDialog = lazy(() => import('./PhotoDialog'));

export function PersonPage({ id }: { id: string }) {
  const space = useSpace();
  const { chart } = space;
  const navigate = useNavigate();
  const [asked, setAsked] = useState<Asked>(null);
  const [editing, setEditing] = useState(false);
  const [photo, setPhoto] = useState(false);
  const work = useWork();
  const person = chart.person[id];
  const index = indexOf(chart);
  if (!person)
    return (
      <Page title='This person isn’t in the chart.' about='They may have left, or the link may be old. Changes shows who was removed and when.'>
        <Button asChild><SpaceLink to='people'>See everyone</SpaceLink></Button>
      </Page>
    );
  const first = firstName(person.name);
  const may = (key: keyof Person) => space.can({ op: 'editPerson', id, set: { [key]: person[key] } });
  const mayEdit = may('job');
  const own = space.me.personId === id;
  const reports = index.reportsOf(id);
  const level = (key: FieldKey) => {
    const now = levelOf(chart, key);
    return space.kind !== 'online' || now === 'everyone' ? '' : now === 'admins' ? 'Only admins see this' : 'Only their managers and admins see this';
  };
  const careful = ([
    ['email', 'Email', person.email ? <a className='inline-block min-h-6 underline underline-offset-4' href={`mailto:${person.email}`}>{person.email}</a> : ''],
    ['phone', 'Mobile', person.phone ? <a className='inline-block min-h-6 underline underline-offset-4' href={`tel:${person.phone.replace(/[^+\d]/g, '')}`}>{person.phone}</a> : ''],
    ['birthday', 'Birthday', sayBirthday(person.birthday)],
    ['employeeId', 'Employee ID', person.employeeId]
  ] as [FieldKey, string, React.ReactNode][]).filter(([, , value]) => value);

  return (
    <main id='main'>
      <div className='bg-yellow'>
        <div className='mx-auto grid max-w-6xl md:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]'>
          <div className='flex flex-col justify-between gap-8 px-4 py-8 sm:px-6 sm:py-12'>
            <div>
              <h1 className='display-1 break-words'>{person.name}</h1>
              <p className='mt-4 text-xl leading-snug font-semibold text-balance sm:text-2xl'>{index.titleOf(id)}</p>
              <p className='mt-1 text-lg'>{index.teamOf(id)?.name}{person.kind === 'contractor' ? ', contractor' : person.kind === 'seasonal' ? ', seasonal' : ''}</p>
              {person.leave ? <p className='mt-5 w-fit bg-red px-3 py-2 font-semibold text-white'>{leaveLine(chart, id)}</p> : null}
            </div>
            <div className='no-print flex flex-wrap gap-3'>
              <Button asChild><SpaceLink to='' search={{ at: id }}>Show on the plan</SpaceLink></Button>
              {config.parts.chain && !own ? <Button asChild look='line'><SpaceLink to='' search={{ from: space.me.personId || id, ...(space.me.personId && { to: id }) }}>How do we work together?</SpaceLink></Button> : null}
              {mayEdit ? <Button look='line' onClick={() => setEditing(true)}>{own ? 'Edit your page' : 'Edit'}</Button> : null}
            </div>
          </div>
          <div className='relative max-md:mx-4 max-md:mb-6 max-md:max-w-72'>
            <Face person={person} base={space.photoBase} pixels={640} className='w-full' alt={person.photo ? person.photoAlt || `Portrait of ${person.name}` : ''} />
            {may('photo') ? (
              <Button size='sm' look='line' className='no-print absolute bottom-3 left-3' onClick={() => setPhoto(true)}>{person.photo ? 'Change the portrait' : 'Add a portrait'}</Button>
            ) : null}
          </div>
        </div>
      </div>
      <div className='mx-auto grid max-w-6xl gap-x-12 gap-y-10 px-4 py-10 sm:px-6 md:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]'>
        <div className='flex flex-col gap-10'>
          <section>
            <h2 className='display-3 mb-3'>What {first} does</h2>
            {person.job ? <p className='text-xl leading-snug text-pretty sm:text-2xl'>“{person.job}”</p> : <p className='text-lg text-slate'>{own ? 'Nothing here yet. Write it in your own words, so people know what to come to you for.' : `${first} hasn’t written this yet.`}</p>}
          </section>
          <section>
            <h2 className='display-3 mb-3'>Ask me about</h2>
            {person.ask.length ? (
              <ul className='flex flex-col'>
                {person.ask.map((phrase) => <li key={phrase} className='border-t border-line py-2.5 text-lg last:border-b'>{phrase}</li>)}
              </ul>
            ) : <p className='text-lg text-slate'>Nothing yet. “Who do I ask” finds people by what they write here.</p>}
          </section>
          {person.meet.length ? (
            <section>
              <h2 className='display-3 mb-3'>People to meet first</h2>
              <MeetList id={id} />
            </section>
          ) : null}
          {reports.length ? (
            <section>
              <h2 className='display-3 mb-3'>{plural(reports.length, 'person reports', 'people report')} to {first}</h2>
              <ul className='grid gap-x-6 sm:grid-cols-2'>
                {reports.map((other) => (
                  <li key={other} className='border-t border-line'>
                    <SpaceLink to={chart.person[other] ? `people/${other}` : ''} search={chart.person[other] ? undefined : { at: other }} className='block py-2.5 hover:bg-fog'><PersonLine chart={chart} id={other} /></SpaceLink>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>
        <div className='flex flex-col gap-8'>
          <section className='border-t-2 border-navy pt-5'>
            <h2 className='sr-only'>Details</h2>
            <PersonFacts chart={chart} id={id} onPick={(other) => navigate({ to: (chart.person[other] ? `${space.base}/people/${other}` : space.base) as '/', search: (chart.person[other] ? {} : { at: other }) as never })} />
          </section>
          {careful.length ? (
            <section className='border-t-2 border-navy pt-5'>
              <h2 className='sr-only'>Contact</h2>
              <dl className='grid grid-cols-[6.5rem_1fr] gap-x-3 gap-y-3 text-[15px]'>
                {careful.map(([key, label, value]) => (
                  <div key={key} className='contents'>
                    <dt className='text-slate'>{label}</dt>
                    <dd className='min-w-0 break-words'>{value}{level(key) ? <span className='block text-sm text-slate'>{level(key)}</span> : null}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ) : null}
          {space.isAdmin ? (
            <section className='border-t-2 border-navy pt-5'>
              <h2 className='mb-3 font-sans text-base font-semibold'>Place in the chart</h2>
              <Problem>{work.error}</Problem>
              <div className='flex flex-wrap gap-2.5'>
                <Button size='sm' look='line' onClick={() => setAsked({ what: 'move', id })}>Move</Button>
                <Button size='sm' look='line' onClick={() => setAsked({ what: 'role', id })}>Add a second role</Button>
                {(index.seatsOf.get(id) ?? []).filter((seat) => !seat.main).map((seat) => (
                  <Button key={seat.id} size='sm' look='line' disabled={work.busy} onClick={() => work.run(() => space.commit([{ op: 'removeSeat', id, seatId: seat.id }]))}>End the role {chart.role[seat.roleId]?.title}</Button>
                ))}
                <Button size='sm' look='line' onClick={() => setAsked({ what: 'remove', id })}>Remove {first}</Button>
              </div>
            </section>
          ) : null}
        </div>
      </div>
      {editing ? <EditPerson id={id} onClose={() => setEditing(false)} /> : null}
      {photo ? <Suspense fallback={null}><PhotoDialog person={person} onClose={() => setPhoto(false)} /></Suspense> : null}
      <Dialogs asked={asked} onClose={() => setAsked(null)} chart={chart} onDone={() => (space.sheet ? navigate({ to: space.base as '/' }) : undefined)} />
    </main>
  );
}

export function MeetList({ id }: { id: string }) {
  const { chart } = useSpace();
  const person = chart.person[id]!;
  return (
    <ol className='flex flex-col'>
      {person.meet.filter((item) => chart.person[item.id]).map((item) => (
        <li key={item.id} className='border-t border-line last:border-b'>
          <SpaceLink to={`people/${item.id}`} className='block py-2.5 hover:bg-fog'>
            <PersonLine chart={chart} id={item.id} note={item.why ? <span className='mt-0.5 block text-[15px]'>{item.why}</span> : null} />
          </SpaceLink>
        </li>
      ))}
    </ol>
  );
}

const lines = (value: string) => value.split('\n').map((item) => item.trim()).filter(Boolean);

function EditPerson({ id, onClose }: { id: string; onClose: () => void }) {
  const space = useSpace();
  const { chart } = space;
  const work = useWork();
  const person = chart.person[id]!;
  const index = indexOf(chart);
  const [form, setForm] = useState(() => ({
    name: person.name, title: index.titleOf(id), kind: person.kind, job: person.job, ask: person.ask.join('\n'), place: person.place, hours: person.hours, start: person.start,
    languages: person.languages.join(', '), email: person.email, phone: person.phone, birthday: sayBirthday(person.birthday), employeeId: person.employeeId,
    away: Boolean(person.leave), until: person.leave?.until ?? '', cover: person.leave?.cover ?? '', meet: person.meet
  }));
  const set = (next: Partial<typeof form>) => setForm({ ...form, ...next });
  const hidden = space.kind === 'online' ? hiddenFields(chart, space.me, id) : new Set<string>();
  const may = (key: keyof Person) => !hidden.has(key) && space.can({ op: 'editPerson', id, set: { [key]: person[key] } });
  const dotted = index.dotted.get(id) ?? [];
  const [second, setSecond] = useState('');
  const [why, setWhy] = useState('');

  const save = async () => {
    const birthday = form.birthday ? readBirthday(form.birthday) : '';
    if (form.birthday && !birthday) throw new Error('Write the birthday as a month and a day, like “May 14”.');
    const all: Partial<Person> = {
      name: form.name, kind: form.kind, job: form.job, ask: lines(form.ask), place: form.place, hours: form.hours, start: form.start,
      languages: form.languages.split(',').map((item) => item.trim()).filter(Boolean), email: form.email, phone: form.phone, birthday, employeeId: form.employeeId,
      leave: form.away ? { until: form.until, cover: form.cover } : null, meet: form.meet
    };
    const changed = Object.fromEntries(Object.entries(all).filter(([key, value]) => may(key as keyof Person) && JSON.stringify(value) !== JSON.stringify(person[key as keyof Person]))) as Partial<Person>;
    const ops: Op[] = [];
    if (Object.keys(changed).length) ops.push({ op: 'editPerson', id, set: changed });
    if (form.title.trim() !== index.titleOf(id)) ops.push({ op: 'setTitle', id, title: form.title });
    if (second) ops.push({ op: 'addDotted', id, bossId: second, note: why });
    if (ops.length) await space.commit(ops);
    onClose();
  };
  const { text } = config.limits;
  const places = companyOf(chart).places;
  return (
    <Dialog open onClose={onClose} title={space.me.personId === id ? 'Your page' : person.name} wide>
      <form
        className='flex flex-col gap-6'
        onSubmit={(event) => {
          event.preventDefault();
          void work.run(save);
        }}
      >
        <div className='grid gap-5 sm:grid-cols-2'>
          {may('name') ? <Field label='Name'>{(p) => <Input {...p} required maxLength={text.name} value={form.name} onChange={(e) => set({ name: e.target.value })} />}</Field> : null}
          {space.can({ op: 'setTitle', id, title: '' }) ? <Field label='Job title'>{(p) => <Input {...p} required maxLength={text.title} value={form.title} onChange={(e) => set({ title: e.target.value })} />}</Field> : null}
          <Field className='sm:col-span-2' label='The job in their own words' hint='1 or 2 sentences, the way you’d say it to a new colleague.'>{(p) => <Textarea {...p} maxLength={text.job} value={form.job} onChange={(e) => set({ job: e.target.value })} />}</Field>
          <Field className='sm:col-span-2' label='Ask me about' hint='1 topic per line, up to 12. “Who do I ask” searches these first.'>{(p) => <Textarea {...p} rows={4} value={form.ask} onChange={(e) => set({ ask: e.target.value })} />}</Field>
          {may('place') ? <Field label='Place'>{(p) => <><Input {...p} list='places' maxLength={80} value={form.place} onChange={(e) => set({ place: e.target.value })} /><datalist id='places'>{places.map((place) => <option key={place.name} value={place.name} />)}</datalist></>}</Field> : null}
          {may('hours') ? <Field label='Working hours'>{(p) => <Input {...p} maxLength={80} placeholder='Mon to Thu, 6 AM to 4 PM' value={form.hours} onChange={(e) => set({ hours: e.target.value })} />}</Field> : null}
          {may('languages') ? <Field label='Languages' hint='Separate them with commas.'>{(p) => <Input {...p} value={form.languages} onChange={(e) => set({ languages: e.target.value })} />}</Field> : null}
          {may('start') ? <Field label='Start date'>{(p) => <Input {...p} type='date' value={form.start} onChange={(e) => set({ start: e.target.value })} />}</Field> : null}
          {may('kind') ? (
            <Field label='Kind'>{(p) => <Select {...p} value={form.kind} onChange={(e) => set({ kind: e.target.value as PersonKind })}><option value='employee'>Employee</option><option value='contractor'>Contractor</option><option value='seasonal'>Seasonal</option></Select>}</Field>
          ) : null}
          {may('email') ? <Field label='Email'>{(p) => <Input {...p} type='email' value={form.email} onChange={(e) => set({ email: e.target.value })} />}</Field> : null}
          {may('phone') ? <Field label='Mobile number'>{(p) => <Input {...p} type='tel' maxLength={40} value={form.phone} onChange={(e) => set({ phone: e.target.value })} />}</Field> : null}
          {may('birthday') ? <Field label='Birthday' hint='Month and day. Lanyard never keeps the year.'>{(p) => <Input {...p} placeholder='May 14' value={form.birthday} onChange={(e) => set({ birthday: e.target.value })} />}</Field> : null}
          {may('employeeId') ? <Field label='Employee ID'>{(p) => <Input {...p} maxLength={40} value={form.employeeId} onChange={(e) => set({ employeeId: e.target.value })} />}</Field> : null}
        </div>
        {may('leave') ? (
          <fieldset className='flex flex-col gap-4 bg-fog p-4'>
            <label className='flex min-h-9 items-center gap-3 font-semibold'><input type='checkbox' className='size-5 accent-navy' checked={form.away} onChange={(e) => set({ away: e.target.checked })} />On leave</label>
            {form.away ? (
              <div className='grid gap-4 sm:grid-cols-2'>
                <Field label='Back on'>{(p) => <Input {...p} type='date' value={form.until} onChange={(e) => set({ until: e.target.value })} />}</Field>
                <Field label='Who covers'>{(p) => <Select {...p} value={form.cover} onChange={(e) => set({ cover: e.target.value })}><option value=''>Nobody yet</option><Options items={nodeOptions(chart, new Set([id, ...Object.keys(chart.job)]))} /></Select>}</Field>
              </div>
            ) : null}
          </fieldset>
        ) : null}
        {may('meet') ? (
          <fieldset className='flex flex-col gap-4 bg-fog p-4'>
            <legend className='sr-only'>People to meet</legend>
            <p className='font-semibold'>People to meet in the first weeks</p>
            {form.meet.map((item, i) => (
              <div key={i} className='grid gap-3 sm:grid-cols-[1fr_1.4fr_auto]'>
                <Select aria-label='Who' value={item.id} onChange={(e) => set({ meet: form.meet.map((m, j) => (j === i ? { ...m, id: e.target.value } : m)) })}><option value=''>Choose a person</option><Options items={nodeOptions(chart, new Set([id, ...Object.keys(chart.job)]))} /></Select>
                <Input aria-label='Why' placeholder='Why them?' maxLength={200} value={item.why} onChange={(e) => set({ meet: form.meet.map((m, j) => (j === i ? { ...m, why: e.target.value } : m)) })} />
                <Button look='plain' onClick={() => set({ meet: form.meet.filter((_, j) => j !== i) })}>Remove</Button>
              </div>
            ))}
            {form.meet.length < 8 ? <Button look='line' size='sm' className='self-start' onClick={() => set({ meet: [...form.meet, { id: '', why: '' }] })}>Add somebody to meet</Button> : null}
          </fieldset>
        ) : null}
        {space.isAdmin ? (
          <fieldset className='flex flex-col gap-4 bg-fog p-4'>
            <p className='font-semibold'>Second boss, on a dotted line</p>
            {dotted.map((line) => (
              <p key={line.id} className='flex flex-wrap justify-between gap-3'>
                <span>{index.nameOf(line.to)}{line.note ? `: ${line.note}` : ''}</span>
                <Button look='plain' disabled={work.busy} onClick={() => work.run(() => space.commit([{ op: 'removeDotted', id, bossId: line.to }]))}>Remove</Button>
              </p>
            ))}
            <div className='grid gap-4 sm:grid-cols-2'>
              <Field label='Also reports to'>{(p) => <Select {...p} value={second} onChange={(e) => setSecond(e.target.value)}><option value=''>Nobody else</option><Options items={nodeOptions(chart, new Set([id, index.managerOf(id), ...dotted.map((line) => line.to)]))} /></Select>}</Field>
              {second ? <Field label='For what'>{(p) => <Input {...p} maxLength={200} value={why} onChange={(e) => setWhy(e.target.value)} />}</Field> : null}
            </div>
          </fieldset>
        ) : null}
        <Problem>{work.error}</Problem>
        <div className='sticky bottom-0 -mx-5 -mb-5 flex gap-3 border-t-2 border-navy bg-white px-5 py-3'>
          <Button type='submit' disabled={work.busy}>{work.busy ? 'Saving…' : 'Save'}</Button>
          <Button look='line' onClick={onClose}>Cancel</Button>
        </div>
      </form>
    </Dialog>
  );
}
