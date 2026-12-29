import { useMemo, useState } from 'react';
import { Button } from '~/components/ui/button';
import { Dialog } from '~/components/ui/dialog';
import { Field, Input, Select, Textarea } from '~/components/ui/field';
import { config } from '~/lanyard.config';
import { type Op, defaultBoss } from '~/org/ops';
import { indexOf } from '~/org/query';
import type { Chart, Floor } from '~/org/types';
import { newId } from '~/org/types';
import { Options, Problem, nodeOptions, teamOptions, useWork } from './bits';
import { useSpace } from './workspace';

/** Everything that opens on top of the chart. */
export type Asked =
  | { what: 'move'; id: string }
  | { what: 'move-team'; id: string }
  | { what: 'add'; teamId?: string }
  | { what: 'fill'; id: string }
  | { what: 'team'; id?: string; parentId?: string }
  | { what: 'remove'; id: string }
  | { what: 'role'; id: string }
  | null;

export function Dialogs({ asked, onClose, chart, onDone }: { asked: Asked; onClose: () => void; chart: Chart; onDone?: (id: string) => void }) {
  if (!asked) return null;
  const done = (id = '') => {
    onClose();
    if (id) onDone?.(id);
  };
  const props = { onClose, chart, done };
  switch (asked.what) {
    case 'move':
      return <Move key={asked.id} id={asked.id} {...props} />;
    case 'move-team':
      return <MoveTeam key={asked.id} id={asked.id} {...props} />;
    case 'add':
      return <Add teamId={asked.teamId} {...props} />;
    case 'fill':
      return <Fill id={asked.id} {...props} />;
    case 'team':
      return <TeamForm id={asked.id} parentId={asked.parentId} {...props} />;
    case 'remove':
      return <Remove id={asked.id} {...props} />;
    case 'role':
      return <SecondRole id={asked.id} {...props} />;
  }
}
type P = { onClose: () => void; chart: Chart; done: (id?: string) => void };

/** 2 ways to make a change, always side by side and never mixed up. */
function TwoWays({ ops, done, id, disabled }: { ops: Op[]; done: (id?: string) => void; id: string; disabled?: boolean }) {
  const space = useSpace();
  const work = useWork();
  const real = ops.every((op) => space.can(op));
  return (
    <>
      <Problem>{work.error}</Problem>
      <div className='flex flex-wrap gap-3'>
        {space.canSheet && config.parts.sheets ? (
          <Button
            look='yellow'
            disabled={disabled || work.busy}
            onClick={() =>
              work.run(() => {
                for (const op of ops) space.move(op);
                done(id);
              })
            }
          >
            Put it on a what-if sheet
          </Button>
        ) : null}
        {real && !space.sheet ? (
          <Button look='line' disabled={disabled || work.busy} onClick={() => work.run(async () => (await space.commit(ops), done(id)))}>
            {work.busy ? 'Saving…' : 'Change the real chart'}
          </Button>
        ) : null}
      </div>
    </>
  );
}

function Move({ id, onClose, chart, done }: P & { id: string }) {
  const index = indexOf(chart);
  const from = index.teamOf(id)?.id ?? '';
  const boss = index.managerOf(id);
  const [teamId, setTeam] = useState(from);
  const [bossId, setBoss] = useState(boss);
  const [touched, setTouched] = useState(false);
  const name = index.nameOf(id);
  const below = useMemo(() => new Set([id, ...index.below(id)]), [chart, id]);
  const op: Op = { op: 'movePerson', id, teamId, bossId, was: { teamId: from, bossId: boss } };
  return (
    <Dialog open onClose={onClose} title={`Move ${name}`} about='A what-if sheet lies over the plan. The real chart stays as it is until someone makes the sheet real.'>
      <Field label='Team'>
        {(props) => (
          <Select
            {...props}
            value={teamId}
            onChange={(event) => {
              setTeam(event.target.value);
              // The new team's lead is the likely boss, until someone chooses.
              if (!touched) {
                const next = event.target.value === from ? boss : defaultBoss(chart, event.target.value, id);
                setBoss(below.has(next) ? boss : next);
              }
            }}
          >
            <Options items={teamOptions(chart)} />
          </Select>
        )}
      </Field>
      <Field label='Boss' hint='People who report to them, at any distance, aren’t in this list.'>
        {(props) => (
          <Select
            {...props}
            value={bossId}
            onChange={(event) => {
              setBoss(event.target.value);
              setTouched(true);
            }}
          >
            <option value=''>Nobody</option>
            <Options items={nodeOptions(chart, below)} />
          </Select>
        )}
      </Field>
      <TwoWays ops={[op]} done={done} id={id} disabled={teamId === from && bossId === boss} />
    </Dialog>
  );
}

function MoveTeam({ id, onClose, chart, done }: P & { id: string }) {
  const team = chart.team[id]!;
  const [parentId, setParent] = useState(team.parentId);
  const inside = new Set(indexOf(chart).teamsBelow(id));
  return (
    <Dialog open onClose={onClose} title={`Move ${team.name}`} about='The people and teams in it come along. Its lead will report to the lead of the team it moves into.'>
      <Field label='Move it into'>
        {(props) => (
          <Select {...props} value={parentId} onChange={(event) => setParent(event.target.value)}>
            <option value=''>The top level</option>
            <Options items={teamOptions(chart, inside)} />
          </Select>
        )}
      </Field>
      <TwoWays ops={[{ op: 'moveTeam', id, parentId, was: { parentId: team.parentId } }]} done={done} id={id} disabled={parentId === team.parentId} />
    </Dialog>
  );
}

function Add({ teamId: given, onClose, chart, done }: P & { teamId?: string }) {
  const space = useSpace();
  const work = useWork();
  const [kind, setKind] = useState<'person' | 'job'>('person');
  const [name, setName] = useState('');
  const [title, setTitle] = useState('');
  const teams = teamOptions(chart);
  const [teamId, setTeam] = useState(given ?? teams[0]?.id ?? '');
  const [newTeam, setNewTeam] = useState('');
  const [bossId, setBoss] = useState<string | null>(null);
  const boss = bossId ?? defaultBoss(chart, teamId);
  const save = async () => {
    const id = newId(kind === 'person' ? 'p' : 'j');
    const ops: Op[] = [];
    let team = teamId;
    if (!team) {
      team = newId('t');
      ops.push({ op: 'addTeam', id: team, name: newTeam || 'Team', parentId: '', leadId: '' });
    }
    ops.push(kind === 'person' ? { op: 'addPerson', id, person: { name }, teamId: team, title, bossId: boss } : { op: 'addJob', id, teamId: team, title, bossId: boss });
    if (!teamId && kind === 'person') ops.push({ op: 'editTeam', id: team, set: { leadId: id } });
    await space.commit(ops);
    done(id);
  };
  return (
    <Dialog open onClose={onClose} title={kind === 'person' ? 'Add a person' : 'Open a job'}>
      <form
        className='flex flex-col gap-5'
        onSubmit={(event) => {
          event.preventDefault();
          void work.run(save);
        }}
      >
        <fieldset className='flex gap-5'>
          <legend className='sr-only'>What to add</legend>
          {(['person', 'job'] as const).map((item) => (
            <label key={item} className='flex min-h-11 items-center gap-2 font-semibold'>
              <input type='radio' name='kind' checked={kind === item} onChange={() => setKind(item)} className='size-5 accent-navy' />
              {item === 'person' ? 'A person' : 'An open job'}
            </label>
          ))}
        </fieldset>
        {kind === 'person' ? <Field label='Name'>{(props) => <Input {...props} required maxLength={config.limits.text.name} value={name} onChange={(e) => setName(e.target.value)} autoFocus />}</Field> : null}
        <Field label='Job title'>{(props) => <Input {...props} required maxLength={config.limits.text.title} value={title} onChange={(e) => setTitle(e.target.value)} />}</Field>
        <Field label='Team'>
          {(props) =>
            teams.length ? (
              <Select {...props} value={teamId} onChange={(e) => setTeam(e.target.value)}>
                <Options items={teams} />
              </Select>
            ) : (
              <Input {...props} required placeholder='Front Office' value={newTeam} onChange={(e) => setNewTeam(e.target.value)} />
            )
          }
        </Field>
        <Field label='Boss'>
          {(props) => (
            <Select {...props} value={boss} onChange={(e) => setBoss(e.target.value)}>
              <option value=''>Nobody</option>
              <Options items={nodeOptions(chart)} />
            </Select>
          )}
        </Field>
        <Problem>{work.error}</Problem>
        <Button type='submit' disabled={work.busy} className='self-start'>
          {work.busy ? 'Saving…' : kind === 'person' ? 'Add this person' : 'Open this job'}
        </Button>
      </form>
    </Dialog>
  );
}

function Fill({ id, onClose, chart, done }: P & { id: string }) {
  const space = useSpace();
  const work = useWork();
  const [name, setName] = useState('');
  const job = chart.job[id];
  if (!job) return null;
  return (
    <Dialog open onClose={onClose} title={job.title} about={`Who takes this job in ${chart.team[job.teamId]?.name}? They get its place, its boss, and everyone who reports to it.`}>
      <form
        className='flex flex-col gap-5'
        onSubmit={(event) => {
          event.preventDefault();
          void work.run(async () => {
            const personId = newId('p');
            await space.commit([{ op: 'fillJob', id, personId, name }]);
            done(personId);
          });
        }}
      >
        <Field label='Name'>{(props) => <Input {...props} required autoFocus maxLength={config.limits.text.name} value={name} onChange={(e) => setName(e.target.value)} />}</Field>
        <Problem>{work.error}</Problem>
        <Button type='submit' disabled={work.busy} className='self-start'>
          {work.busy ? 'Saving…' : 'Fill this job'}
        </Button>
      </form>
    </Dialog>
  );
}

const floorNames: [Floor | '', string][] = [['', 'Same as the team above'], ['white', 'White'], ['yellow', 'Signal yellow'], ['red', 'Signal red'], ['navy', 'Navy']];

function TeamForm({ id, parentId = '', onClose, chart, done }: P & { id?: string; parentId?: string }) {
  const space = useSpace();
  const work = useWork();
  const team = id ? chart.team[id] : undefined;
  const [name, setName] = useState(team?.name ?? '');
  const [about, setAbout] = useState(team?.about ?? '');
  const [leadId, setLead] = useState(team?.leadId ?? '');
  const [interim, setInterim] = useState(team?.interim ?? '');
  const [floor, setFloor] = useState<Floor | ''>(team?.floor ?? '');
  const [parent, setParent] = useState(parentId);
  const onlyAbout = Boolean(team) && !space.isAdmin;
  return (
    <Dialog open onClose={onClose} title={team ? `Change ${team.name}` : 'Add a team'}>
      <form
        className='flex flex-col gap-5'
        onSubmit={(event) => {
          event.preventDefault();
          void work.run(async () => {
            const teamId = id ?? newId('t');
            await space.commit(
              onlyAbout
                ? [{ op: 'editTeam', id: teamId, set: { about } }]
                : team
                  ? [{ op: 'editTeam', id: teamId, set: { name, about, leadId, floor, interim } }]
                  : [{ op: 'addTeam', id: teamId, name, parentId: parent, leadId, about, floor }]
            );
            done(teamId);
          });
        }}
      >
        {!onlyAbout ? <Field label='Name'>{(props) => <Input {...props} required autoFocus maxLength={config.limits.text.team} value={name} onChange={(e) => setName(e.target.value)} />}</Field> : null}
        <Field label='What this team does' hint='“Who do I ask” reads this too.'>
          {(props) => <Textarea {...props} maxLength={config.limits.text.job} value={about} onChange={(e) => setAbout(e.target.value)} />}
        </Field>
        {!onlyAbout ? (
          <>
            {!team ? (
              <Field label='Part of'>
                {(props) => (
                  <Select {...props} value={parent} onChange={(e) => setParent(e.target.value)}>
                    <option value=''>The top level</option>
                    <Options items={teamOptions(chart)} />
                  </Select>
                )}
              </Field>
            ) : null}
            <Field label='Lead'>
              {(props) => (
                <Select {...props} value={leadId} onChange={(e) => setLead(e.target.value)}>
                  <option value=''>Nobody yet</option>
                  <Options items={nodeOptions(chart)} />
                </Select>
              )}
            </Field>
            {team && leadId ? (
              <Field label='Only filling in since' hint='Leave it empty when they are the real lead.'>
                {(props) => <Input {...props} type='date' value={interim} onChange={(e) => setInterim(e.target.value)} />}
              </Field>
            ) : null}
            <Field label='Floor color on the plan'>
              {(props) => (
                <Select {...props} value={floor} onChange={(e) => setFloor(e.target.value as Floor | '')}>
                  {floorNames.map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          </>
        ) : null}
        <Problem>{work.error}</Problem>
        <Button type='submit' disabled={work.busy} className='self-start'>
          {work.busy ? 'Saving…' : team ? 'Save the team' : 'Add this team'}
        </Button>
      </form>
    </Dialog>
  );
}

function Remove({ id, onClose, chart, done }: P & { id: string }) {
  const space = useSpace();
  const work = useWork();
  const index = indexOf(chart);
  const team = chart.team[id];
  const job = chart.job[id];
  const name = team?.name ?? (job ? job.title : index.nameOf(id));
  const reports = index.reportsOf(id).length;
  const boss = index.nameOf(index.managerOf(id));
  const about = team
    ? `Its people and teams move into ${chart.team[team.parentId]?.name ?? 'the top level'}. You can undo this in Changes.`
    : `${reports ? `${reports === 1 ? '1 person who reports' : `${reports} people who report`} to them will report to ${boss || 'nobody'}. ` : ''}You can undo this in Changes.`;
  return (
    <Dialog open onClose={onClose} title={job ? `Close the job ${name}?` : `Remove ${name}?`} about={about}>
      <Problem>{work.error}</Problem>
      <div className='flex flex-wrap gap-3'>
        <Button look='red' disabled={work.busy} onClick={() => work.run(async () => (await space.commit([team ? { op: 'removeTeam', id } : job ? { op: 'removeJob', id } : { op: 'removePerson', id }]), done()))}>
          {work.busy ? 'Removing…' : job ? 'Close this job' : `Remove ${team ? 'this team' : 'this person'}`}
        </Button>
        <Button look='line' onClick={onClose}>
          Keep {team ? 'it' : job ? 'it open' : 'them'}
        </Button>
      </div>
    </Dialog>
  );
}

function SecondRole({ id, onClose, chart, done }: P & { id: string }) {
  const space = useSpace();
  const work = useWork();
  const index = indexOf(chart);
  const own = index.teamOf(id)?.id ?? '';
  const teams = teamOptions(chart);
  const [teamId, setTeam] = useState(teams.find((team) => team.id !== own)?.id ?? own);
  const [title, setTitle] = useState('');
  return (
    <Dialog open onClose={onClose} title={`A second role for ${index.nameOf(id)}`} about='They stay in their main room and also show up in this one.'>
      <form
        className='flex flex-col gap-5'
        onSubmit={(event) => {
          event.preventDefault();
          void work.run(async () => (await space.commit([{ op: 'addSeat', id, teamId, title }]), done(id)));
        }}
      >
        <Field label='Team'>
          {(props) => (
            <Select {...props} value={teamId} onChange={(e) => setTeam(e.target.value)}>
              <Options items={teams} />
            </Select>
          )}
        </Field>
        <Field label='Job title there'>{(props) => <Input {...props} required maxLength={config.limits.text.title} value={title} onChange={(e) => setTitle(e.target.value)} />}</Field>
        <Problem>{work.error}</Problem>
        <Button type='submit' disabled={work.busy} className='self-start'>
          Add the role
        </Button>
      </form>
    </Dialog>
  );
}
