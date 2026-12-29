import { config } from '~/lanyard.config';
import { Draft, checkChart } from '../draft';
import { readBirthday, readDay } from '../dates';
import { findCircle, indexOf } from '../query';
import { cleanText, distance, fold, listOf, plural } from '../text';
import { type Chart, type Patch, type Person, type PersonKind, newId } from '../types';
import { type ColumnKey, type Mapping, columnNames } from './columns';
import { unsafeCell } from './table';

/** `stop` must be fixed before saving. `note` is something to know. */
export type Problem = {
  id: string;
  kind: 'stop' | 'note';
  what: 'no-name' | 'same-name' | 'same-person' | 'boss-missing' | 'boss-unclear' | 'own-boss' | 'circle' | 'value' | 'column' | 'open' | 'rule' | 'no-boss';
  say: string;
  /** Rows it is about, counted as the spreadsheet counts them. */
  rows: number[];
  /** The cell a fix goes into. */
  fix?: { row: number; column: ColumnKey; choices: { value: string; label: string }[] };
};

export type ImportInput = {
  rows: string[][];
  mapping: Mapping;
  hasHead: boolean;
  /** Cells the user corrected, keyed "row:column". A boss can be "=row:12". */
  fixes: Record<string, string>;
  /** Take out the people who aren't in this list. */
  removeMissing: boolean;
};

export type ImportPlan = {
  chart: Chart;
  patches: Patch[];
  problems: Problem[];
  added: string[];
  updated: { name: string; fields: string[] }[];
  same: number;
  missing: { id: string; name: string }[];
  openJobs: number;
  /** Every row lands in exactly 1 of these. */
  counted: { rows: number; people: number; jobs: number; waiting: number };
};

type Row = {
  n: number;
  id: string;
  open: boolean;
  isNew: boolean;
  cells: Partial<Record<ColumnKey, string>>;
  name: string;
};

const openNames = /^(open|vacant|vacancy|tbd|tbh|to be hired|open (role|position|job)|new hire)\b/i;

/** Works out what a list would do to a chart. Changes nothing. */
export function planImport(chart: Chart, input: ImportInput): ImportPlan {
  const { mapping, fixes } = input;
  const problems: Problem[] = [];
  const problem = (item: Omit<Problem, 'id'>) =>
    problems.push({ ...item, id: `${item.what}-${item.rows.join('-')}-${problems.length}` });
  const body = input.hasHead ? input.rows.slice(1) : input.rows;
  const offset = input.hasHead ? 2 : 1;
  const now = indexOf(chart);

  mapping.forEach((key, i) => {
    if (key || !input.hasHead) return;
    const head = input.rows[0]?.[i];
    if (head && body.some((row) => row[i]))
      problem({ kind: 'note', what: 'column', rows: [], say: `The column “${head}” won’t be imported. Choose what it holds above if you need it.` });
  });

  // 1. Read the rows.
  const waiting: number[] = [];
  const rows: Row[] = [];
  body.forEach((line, i) => {
    const n = i + offset;
    const cells: Row['cells'] = {};
    mapping.forEach((key, column) => {
      if (key) cells[key] = unsafeCell(line[column] ?? '');
    });
    for (const [at, value] of Object.entries(fixes)) {
      const [row, key] = at.split(':');
      if (Number(row) === n) cells[key as ColumnKey] = value;
    }
    const raw = cells.name || [cells.first, cells.last].filter(Boolean).join(' ');
    const name = cleanText(flip(raw), config.limits.text.name);
    if (!name) {
      const title = cells.title ? ` (${cells.title})` : '';
      waiting.push(n);
      problem({
        kind: 'stop',
        what: 'no-name',
        rows: [n],
        say: `Row ${n}${title} has no name. Write 1, or write “Open” for a job nobody holds yet.`,
        fix: { row: n, column: 'name', choices: [] }
      });
      return;
    }
    rows.push({ n, id: '', open: openNames.test(name), isNew: true, cells, name });
  });

  // 2. Match rows with people who are already in the chart.
  const people = rows.filter((row) => !row.open);
  const byId = new Map<string, string>();
  const byEmail = new Map<string, string>();
  const byName = new Map<string, string[]>();
  for (const person of Object.values(chart.person)) {
    if (person.employeeId) byId.set(fold(person.employeeId), person.id);
    if (person.email) byEmail.set(fold(person.email), person.id);
    const key = fold(person.name);
    byName.set(key, [...(byName.get(key) ?? []), person.id]);
  }
  const taken = new Map<string, Row>();
  const claim = (row: Row, id: string | undefined): boolean => {
    if (!id || row.id) return false;
    if (taken.has(id)) return false;
    taken.set(id, row);
    row.id = id;
    row.isNew = false;
    return true;
  };
  for (const row of people) claim(row, row.cells.employeeId ? byId.get(fold(row.cells.employeeId)) : undefined);
  for (const row of people) claim(row, row.cells.email ? byEmail.get(fold(row.cells.email)) : undefined);
  // By name: with several people of 1 name, the 1 with the same title or team.
  for (const exact of [true, false])
    for (const row of people) {
      if (row.id) continue;
      const free = (byName.get(fold(row.name)) ?? []).filter((id) => {
        if (taken.has(id)) return false;
        const known = chart.person[id]!;
        const differs = (a: string | undefined, b: string) => Boolean(a && b && fold(a) !== fold(b));
        return !differs(row.cells.employeeId, known.employeeId) && !differs(row.cells.email, known.email);
      });
      const alike = free.filter(
        (id) =>
          (row.cells.title && fold(now.titleOf(id)) === fold(row.cells.title)) ||
          (row.cells.team && fold(now.teamOf(id)?.name ?? '') === fold(row.cells.team))
      );
      claim(row, exact ? alike[0] : free[0]);
    }

  // The same person written twice in 1 list becomes 1 person, and says so.
  const firstByKey = new Map<string, Row>();
  const twice = new Set<Row>();
  for (const row of people) {
    for (const [kind, value] of [['ID', row.cells.employeeId], ['email', row.cells.email]] as const) {
      if (!value) continue;
      const key = `${kind}:${fold(value)}`;
      const first = firstByKey.get(key);
      if (!first) firstByKey.set(key, row);
      else if (first !== row && !twice.has(row)) {
        twice.add(row);
        waiting.push(row.n);
        problem({
          kind: 'stop',
          what: 'same-person',
          rows: [first.n, row.n],
          say: `Rows ${first.n} and ${row.n} (${first.name} and ${row.name}) have the same ${kind}, ${value}. Give 1 of them another, or clear it.`,
          fix: { row: row.n, column: kind === 'ID' ? 'employeeId' : 'email', choices: [] }
        });
      }
    }
  }
  const kept = rows.filter((row) => !twice.has(row));
  for (const row of kept) if (!row.id) row.id = newId(row.open ? 'j' : 'p');

  // Open jobs from an earlier import are found again by title and team.
  const freeJobs = new Set(Object.keys(chart.job));
  for (const row of kept) {
    if (!row.open) continue;
    const again = [...freeJobs].find(
      (id) =>
        fold(chart.job[id]!.title) === fold(row.cells.title || 'Open job') &&
        (!row.cells.team || fold(now.teamOf(id)?.name ?? '') === fold(lastPart(row.cells.team)))
    );
    if (again) {
      freeJobs.delete(again);
      row.id = again;
      row.isNew = false;
    }
  }

  const sameName = new Map<string, Row[]>();
  for (const row of kept)
    if (!row.open) sameName.set(fold(row.name), [...(sameName.get(fold(row.name)) ?? []), row]);
  for (const group of sameName.values())
    if (group.length > 1)
      problem({
        kind: 'note',
        what: 'same-name',
        rows: group.map((row) => row.n),
        say: `${group.length} people are named ${group[0]!.name}: ${listOf(group.map((row) => `row ${row.n}${row.cells.title ? `, ${row.cells.title}` : ''}`))}. Lanyard keeps ${group.length === 2 ? 'both' : 'all of them'}.`
      });

  // 3. Find bosses by ID, email, or name: in the list first, then the chart.
  const inList = { id: new Map<string, Row[]>(), email: new Map<string, Row[]>(), name: sameName, row: new Map<number, Row>() };
  for (const row of kept) {
    inList.row.set(row.n, row);
    if (row.cells.employeeId) inList.id.set(fold(row.cells.employeeId), [row]);
    if (row.cells.email) inList.email.set(fold(row.cells.email), [row]);
  }
  const describe = (row: Row) => `${row.name}${row.cells.title ? `, ${row.cells.title}` : ''} (row ${row.n})`;
  const everyone = [
    ...kept.map((row) => ({ value: `=row:${row.n}`, label: describe(row), name: row.name, id: row.id })),
    ...Object.values(chart.person)
      .filter((person) => !taken.has(person.id))
      .map((person) => ({ value: `=id:${person.id}`, label: `${person.name}, already in the chart`, name: person.name, id: person.id }))
  ];
  const choicesFor = (written: string, row: Row) => {
    const key = fold(written);
    const near = everyone
      .filter((item) => item.id !== row.id)
      .map((item) => {
        const name = fold(item.name);
        const parts = name.split(' ');
        const score = Math.min(
          distance(key, name, 4),
          parts.includes(key) ? 1 : 9,
          key.split(' ').some((part) => part.length > 2 && parts.includes(part)) ? 3 : 9
        );
        return { item, score };
      })
      .sort((a, b) => a.score - b.score || a.item.label.localeCompare(b.item.label));
    return [
      { value: '=none', label: 'Nobody. They report to no one' },
      ...near.map(({ item }) => ({ value: item.value, label: item.label }))
    ];
  };
  const guess = (written: string, row: Row): string => {
    const best = choicesFor(written, row)[1];
    if (!best) return '';
    const name = everyone.find((item) => item.value === best.value)!.name;
    const near = distance(fold(written), fold(name), 3) <= 3 || fold(name).split(' ').includes(fold(written));
    return near ? name : '';
  };

  const resolve = (row: Row, column: 'boss' | 'dotted'): string => {
    const written = (row.cells[column] ?? '').trim();
    if (!written || written === '=none' || /^(none|n\/a|-|—|nobody)$/i.test(written)) return '';
    if (written.startsWith('=row:')) return inList.row.get(Number(written.slice(5)))?.id ?? '';
    if (written.startsWith('=id:')) return chart.person[written.slice(4)] ? written.slice(4) : '';
    const key = fold(flip(written));
    const hits = inList.id.get(key) ?? inList.email.get(key) ?? inList.name.get(key);
    if (hits && hits.length > 1) {
      // 1 of them being this row leaves only the other.
      const others = hits.filter((hit) => hit !== row);
      if (others.length === 1) return others[0]!.id;
      problem({
        kind: 'stop',
        what: 'boss-unclear',
        rows: [row.n],
        say: `Row ${row.n}: ${row.name} reports to ${written}, and there are ${hits.length} people with that name. Which one?`,
        fix: {
          row: row.n,
          column,
          choices: hits.map((hit) => ({ value: `=row:${hit.n}`, label: describe(hit) }))
        }
      });
      return '';
    }
    if (hits) {
      if (hits[0] === row) {
        problem({
          kind: 'stop',
          what: 'own-boss',
          rows: [row.n],
          say: `Row ${row.n}: ${row.name} is written as their own boss. Nobody can be their own boss.`,
          fix: { row: row.n, column, choices: choicesFor('', row) }
        });
        return '';
      }
      return hits[0]!.id;
    }
    const known = byId.get(key) ?? byEmail.get(key);
    const named = byName.get(key) ?? [];
    if (known) return known;
    if (named.length === 1) return named[0]!;
    const near = guess(written, row);
    problem({
      kind: 'stop',
      what: 'boss-missing',
      rows: [row.n],
      say: `Row ${row.n}: ${row.name} reports to “${written}”, who isn’t on the list.${near ? ` Did you mean ${near}?` : ''}`,
      fix: { row: row.n, column, choices: choicesFor(written, row) }
    });
    return '';
  };

  const links: { from: string; to: string; kind: 'main' | 'dotted' }[] = [];
  const bossOf = new Map<string, string>();
  const readsBoss = mapping.includes('boss');
  for (const row of kept) {
    const boss = resolve(row, 'boss');
    if (boss) {
      bossOf.set(row.id, boss);
      links.push({ from: row.id, to: boss, kind: 'main' });
    } else if (!readsBoss && !row.isNew) {
      const held = now.managerOf(row.id);
      if (held) bossOf.set(row.id, held);
    }
    const second = resolve(row, 'dotted');
    if (second && second !== boss) links.push({ from: row.id, to: second, kind: 'dotted' });
  }

  // 4. Circles: name them, leave out 1 line for the preview, and ask.
  const rowById = new Map(kept.map((row) => [row.id, row]));
  const listed = new Set(kept.map((row) => row.id));
  const missing = Object.values(chart.person)
    .filter((person) => !listed.has(person.id))
    .map((person) => ({ id: person.id, name: person.name }));
  const going = new Set(input.removeMissing ? missing.map((item) => item.id) : []);
  const oldLines = Object.values(chart.line).filter(
    (line) =>
      !going.has(line.from) &&
      !going.has(line.to) &&
      !(listed.has(line.from) && (line.kind === 'main' ? readsBoss : mapping.includes('dotted')))
  );
  for (let guard = 0; guard < 200; guard++) {
    const circle = findCircle([...oldLines, ...links]);
    if (!circle) break;
    const name = (id: string) => rowById.get(id)?.name ?? now.nameOf(id);
    const inRows = circle.map((id) => rowById.get(id)).filter((row): row is Row => Boolean(row));
    const row = [...inRows].sort((a, b) => a.n - b.n)[0];
    if (!row) break;
    const next = circle[(circle.indexOf(row.id) + 1) % circle.length]!;
    const cut = links.findIndex((link) => link.from === row.id && link.to === next);
    if (cut < 0) break;
    const kind = links[cut]!.kind;
    links.splice(cut, 1);
    if (kind === 'main') bossOf.delete(row.id);
    const from = circle.indexOf(row.id);
    const turned = [...circle.slice(from), ...circle.slice(0, from)];
    problem({
      kind: 'stop',
      what: 'circle',
      rows: inRows.map((item) => item.n).sort((a, b) => a - b),
      say: `${plural(circle.length, 'person', 'people')} report to each other in a circle: ${[...turned, turned[0]!].map(name).join(' → ')}. Who is ${row.name}’s boss?`,
      fix: {
        row: row.n,
        column: kind === 'main' ? 'boss' : 'dotted',
        choices: choicesFor('', row).filter((choice) => !circle.some((id) => choice.value === `=row:${rowById.get(id)?.n}`))
      }
    });
  }

  // 5. Write the result into a working copy.
  const draft = new Draft(chart);
  const added: string[] = [];
  const updated: ImportPlan['updated'] = [];
  let unchanged = 0;

  const teamIds = new Map<string, string>();
  for (const team of Object.values(chart.team)) {
    teamIds.set(now.teamPath(team.id).map((t) => fold(t.name)).join('>'), team.id);
    if (!teamIds.has(fold(team.name))) teamIds.set(fold(team.name), team.id);
  }
  let order = Object.keys(chart.team).length;
  const newTeams = new Set<string>();
  const makeTeam = (name: string, parentId: string): string => {
    const id = newId('t');
    newTeams.add(id);
    draft.put('team', { id, name: cleanText(name, config.limits.text.team), parentId, leadId: '', about: '', order: ++order, floor: '', interim: '' });
    return id;
  };
  const teamFor = (written: string): string => {
    const parts = written.split(/\s*>\s*/).filter(Boolean);
    let parent = '';
    let path = '';
    let id = '';
    for (const part of parts) {
      path = path ? `${path}>${fold(part)}` : fold(part);
      const found = teamIds.get(path);
      if (found) id = found;
      else {
        id = makeTeam(part, parent);
        teamIds.set(path, id);
        if (!teamIds.has(fold(part))) teamIds.set(fold(part), id);
      }
      parent = id;
    }
    return id;
  };

  const readsTeam = mapping.includes('team') && kept.some((row) => row.cells.team);
  const hasReports = new Set(links.filter((link) => link.kind === 'main').map((link) => link.to));
  const bossTeams = new Map<string, string>();
  const bossTeam = (id: string): string => {
    const known = now.teamOf(id)?.id;
    if (known && !going.has(id)) return known;
    let team = bossTeams.get(id);
    if (!team) {
      const row = rowById.get(id);
      const from = /^(?:head|director|vp|vice president|chief|manager|lead)(?: of|,)\s+(.+)$/i.exec(row?.cells.title ?? '')?.[1];
      team = makeTeam(from ?? `${(row?.name ?? now.nameOf(id)).split(' ')[0]}’s team`, '');
      bossTeams.set(id, team);
    }
    return team;
  };
  const teamOfRow = new Map<string, string>();
  for (const row of kept) {
    let team = '';
    if (row.cells.team) team = teamFor(row.cells.team);
    else if (!row.isNew) team = now.teamOf(row.id)?.id ?? '';
    if (!team) {
      const boss = bossOf.get(row.id);
      if (readsTeam) team = teamFor('No team yet');
      else if (hasReports.has(row.id) || !boss) team = bossTeam(row.id);
      else team = bossTeam(boss);
    }
    teamOfRow.set(row.id, team);
  }

  const roles = new Map(Object.values(chart.role).map((role) => [`${role.teamId}\n${role.title}`, role.id]));
  const roleFor = (teamId: string, title: string): string => {
    const key = `${teamId}\n${title}`;
    let id = roles.get(key);
    if (!id) {
      id = newId('r');
      roles.set(key, id);
      draft.put('role', { id, teamId, title });
    }
    return id;
  };

  const heard = (row: Row, column: ColumnKey, what: string) =>
    problem({
      kind: 'note',
      what: 'value',
      rows: [row.n],
      say: `Row ${row.n}: ${row.name}’s ${columnNames[column].toLowerCase()} “${row.cells[column]}” ${what}`,
      fix: { row: row.n, column, choices: [] }
    });

  let jobs = 0;
  kept.forEach((row, i) => {
    const { cells } = row;
    const teamId = teamOfRow.get(row.id)!;
    let title = cleanText(cells.title, 1000);
    if (title.length > config.limits.text.title) {
      heard(row, 'title', `is longer than ${config.limits.text.title} letters and will be shortened.`);
      title = title.slice(0, config.limits.text.title).trim();
    }
    if (row.open) {
      jobs++;
      const known = chart.job[row.id];
      draft.put('job', {
        id: row.id,
        teamId,
        title: title || 'Open job',
        note: known?.note ?? '',
        since: known?.since ?? '',
        order: known?.order ?? i
      });
      return;
    }
    const known = chart.person[row.id];
    const set: Partial<Person> = { name: row.name };
    const text = (column: 'place' | 'hours' | 'job' | 'employeeId' | 'phone', max: number) => {
      if (cells[column]) set[column] = cleanText(cells[column], max);
    };
    text('place', 80);
    text('hours', 80);
    text('job', config.limits.text.job);
    text('employeeId', 40);
    text('phone', 40);
    if (cells.email) {
      const email = cleanText(cells.email, 254).toLowerCase();
      if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) set.email = email;
      else heard(row, 'email', 'isn’t an email address. It will be left empty.');
    }
    if (cells.start) {
      const day = readDay(cells.start);
      if (day) set.start = day;
      else heard(row, 'start', 'isn’t a date Lanyard can read. It will be left empty.');
    }
    if (cells.birthday) {
      const day = readBirthday(cells.birthday);
      if (day) set.birthday = day;
      else heard(row, 'birthday', 'isn’t a date Lanyard can read. It will be left empty.');
    }
    if (cells.kind) set.kind = readKind(cells.kind);
    const several = (value: string, max: number) =>
      [...new Set(value.split(value.includes(';') ? ';' : /[,|]/).map((item) => cleanText(item, max)).filter(Boolean))].slice(0, 12);
    if (cells.languages) set.languages = several(cells.languages, 40);
    if (cells.ask) set.ask = several(cells.ask, config.limits.text.phrase);

    draft.put('person', {
      ...(known ?? {
        kind: 'employee', job: '', ask: [], place: '', hours: '', start: '', languages: [], email: '', phone: '',
        birthday: '', leave: null, employeeId: '', photo: '', photoAlt: '', meet: []
      }),
      ...set,
      id: row.id
    } as Person);
    const seat = now.mainSeat(row.id);
    const role = roleFor(teamId, title || (known ? now.titleOf(row.id) : '') || 'No title yet');
    if (!seat) draft.put('seat', { id: newId('s'), roleId: role, personId: row.id, main: true, order: i });
    else if (seat.roleId !== role) draft.set('seat', seat.id, { roleId: role });

    if (!known) added.push(row.name);
    else {
      const fields = Object.entries(set)
        .filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(known[key as keyof Person]))
        .map(([key]) => (columnNames[key as ColumnKey] ?? key).toLowerCase());
      if (cells.title && title !== now.titleOf(row.id)) fields.push('job title');
      if (teamId !== now.teamOf(row.id)?.id) fields.push('team');
      if (readsBoss && (bossOf.get(row.id) ?? '') !== now.managerOf(row.id)) fields.push('boss');
      if (fields.length) updated.push({ name: row.name, fields });
      else unchanged++;
    }
  });

  // Lines: keep the ones that didn't change, so history stays readable.
  if (readsBoss || mapping.includes('dotted')) {
    const wanted = new Set(links.map((link) => `${link.from}>${link.to}>${link.kind}`));
    for (const line of Object.values(chart.line)) {
      const read = line.kind === 'main' ? readsBoss : mapping.includes('dotted');
      if (!listed.has(line.from) || !read) continue;
      if (!wanted.delete(`${line.from}>${line.to}>${line.kind}`)) draft.del('line', line.id);
    }
    for (const key of wanted) {
      const [from, to, kind] = key.split('>') as [string, string, 'main' | 'dotted'];
      draft.put('line', { id: newId('l'), from, to, kind, note: '' });
    }
  }

  // People who aren't in the list go only when asked. Their reports move up.
  for (const id of going) {
    let boss = now.managerOf(id);
    while (going.has(boss)) boss = now.managerOf(boss);
    for (const line of Object.values(draft.chart.line)) {
      if (line.from === id) draft.del('line', line.id);
      else if (line.to === id) {
        draft.del('line', line.id);
        if (line.kind === 'main' && boss && boss !== line.from && !going.has(line.from))
          draft.put('line', { ...line, id: newId('l'), to: boss });
      }
    }
    for (const seat of now.seatsOf.get(id) ?? []) draft.del('seat', seat.id);
    draft.del('person', id);
  }
  if (going.size) {
    for (const team of Object.values(draft.chart.team))
      if (going.has(team.leadId)) draft.set('team', team.id, { leadId: '', interim: '' });
    for (const person of Object.values(draft.chart.person)) {
      if (person.leave && going.has(person.leave.cover))
        draft.set('person', person.id, { leave: { ...person.leave, cover: '' } });
      if (person.meet.some((item) => going.has(item.id)))
        draft.set('person', person.id, { meet: person.meet.filter((item) => !going.has(item.id)) });
    }
  }
  const held = new Set(Object.values(draft.chart.seat).map((seat) => seat.roleId));
  for (const role of Object.values(draft.chart.role)) if (!held.has(role.id)) draft.del('role', role.id);

  // 6. New teams find their lead and their place from the reporting lines.
  const done = indexOf(draft.chart);
  for (const id of newTeams) {
    const members = [...done.membersOf(id).map((p) => p.id), ...(done.teamJobs.get(id) ?? []).map((job) => job.id)];
    const inside = new Set(members);
    const top = members
      .filter((m) => !inside.has(done.managerOf(m)))
      .sort((a, b) => done.reportsOf(b).length - done.reportsOf(a).length)[0];
    if (top && (done.reportsOf(top).length || members.length === 1)) draft.set('team', id, { leadId: top });
  }
  for (const id of newTeams) {
    const team = draft.need('team', id);
    if (team.parentId || !team.leadId) continue;
    const above = done.chainUp(team.leadId).map((boss) => done.teamOf(boss)?.id).find((t) => t && t !== id);
    if (!above) continue;
    let loops = false;
    for (let at = above; at; at = draft.get('team', at)?.parentId ?? '') if (at === id) loops = true;
    if (!loops) draft.set('team', id, { parentId: above });
  }

  const alone = kept.filter((row) => !row.open && !bossOf.get(row.id) && !now.managerOf(row.id));
  if (readsBoss && alone.length > 1)
    problem({
      kind: 'note',
      what: 'no-boss',
      rows: alone.map((row) => row.n),
      say: `${alone.length} people have no boss: ${listOf(alone.slice(0, 5).map((row) => row.name).concat(alone.length > 5 ? [`${alone.length - 5} more`] : []))}. That’s fine for a board or for founders.`
    });
  if (jobs)
    problem({
      kind: 'note',
      what: 'open',
      rows: kept.filter((row) => row.open).map((row) => row.n),
      say: `${plural(jobs, 'row is', 'rows are')} read as open jobs, because the name says open, vacant, or TBD.`
    });
  const total = Object.keys(draft.chart.person).length;
  if (total > config.limits.people)
    problem({ kind: 'stop', what: 'rule', rows: [], say: `This would make ${total.toLocaleString('en-US')} people. A chart holds up to ${config.limits.people.toLocaleString('en-US')}.` });
  const broken = checkChart(draft.chart);
  if (broken) problem({ kind: 'stop', what: 'rule', rows: [], say: broken });

  problems.sort((a, b) => Number(a.kind === 'note') - Number(b.kind === 'note') || (a.rows[0] ?? 1e9) - (b.rows[0] ?? 1e9));
  return {
    chart: draft.chart,
    patches: draft.patches(),
    problems,
    added,
    updated,
    same: unchanged,
    missing,
    openJobs: jobs,
    counted: { rows: body.length, people: kept.length - jobs, jobs, waiting: waiting.length }
  };
}

/** "Lee, Chris" to "Chris Lee". */
function flip(name: string): string {
  const parts = name.split(',').map((part) => part.trim());
  return parts.length === 2 && parts[0] && parts[1] && !/^(jr|sr|ii|iii|iv|phd|md|esq)\.?$/i.test(parts[1])
    ? `${parts[1]} ${parts[0]}`
    : name.trim();
}

const lastPart = (path: string) => path.split(/\s*>\s*/).filter(Boolean).pop() ?? '';

function readKind(value: string): PersonKind {
  if (/contract|freelance|consult|vendor|agency|temp\b/i.test(value)) return 'contractor';
  if (/season|summer/i.test(value)) return 'seasonal';
  return 'employee';
}
