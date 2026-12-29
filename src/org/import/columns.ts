import { fold } from '../text';

export const columnKeys = [
  'name',
  'first',
  'last',
  'title',
  'team',
  'boss',
  'dotted',
  'email',
  'employeeId',
  'place',
  'start',
  'phone',
  'birthday',
  'kind',
  'hours',
  'languages',
  'ask',
  'job'
] as const;
export type ColumnKey = (typeof columnKeys)[number];

export const columnNames: Record<ColumnKey, string> = {
  name: 'Name',
  first: 'First name',
  last: 'Last name',
  title: 'Job title',
  team: 'Team',
  boss: 'Boss',
  dotted: 'Dotted-line boss',
  email: 'Email',
  employeeId: 'Employee ID',
  place: 'Place',
  start: 'Start date',
  phone: 'Mobile number',
  birthday: 'Birthday',
  kind: 'Employee or contractor',
  hours: 'Working hours',
  languages: 'Languages',
  ask: 'Ask me about',
  job: 'Job in their own words'
};

const known: Record<ColumnKey, string[]> = {
  name: ['name', 'full name', 'employee', 'employee name', 'person', 'preferred name', 'display name', 'worker', 'staff', 'staff member'],
  first: ['first name', 'first', 'given name', 'forename'],
  last: ['last name', 'last', 'surname', 'family name'],
  title: ['title', 'job title', 'position', 'role', 'job', 'position title', 'business title'],
  team: ['team', 'department', 'dept', 'group', 'division', 'unit', 'org', 'crew', 'function', 'team name', 'department name'],
  boss: ['manager', 'reports to', 'boss', 'supervisor', 'manager name', 'line manager', 'reporting to', 'manager email', 'manager id', 'supervisor name', 'direct manager', 'managers email', 'reports to email', 'reports to id'],
  dotted: ['dotted line', 'dotted line manager', 'dotted line boss', 'second manager', 'matrix manager', 'also reports to', 'dotted'],
  email: ['email', 'e mail', 'email address', 'work email', 'mail'],
  employeeId: ['id', 'employee id', 'employee number', 'emp id', 'staff id', 'worker id', 'number', 'employee no', 'personnel number'],
  place: ['place', 'location', 'office', 'site', 'work location', 'city', 'base', 'terminal'],
  start: ['start date', 'start', 'hire date', 'hired', 'date hired', 'joined', 'join date', 'started'],
  phone: ['phone', 'mobile', 'cell', 'mobile number', 'phone number', 'cell phone', 'mobile phone'],
  birthday: ['birthday', 'date of birth', 'dob', 'birth date'],
  kind: ['type', 'employment type', 'worker type', 'status', 'contract', 'employee type', 'kind', 'employee or contractor'],
  hours: ['hours', 'working hours', 'work hours', 'shift', 'schedule'],
  languages: ['languages', 'language', 'speaks', 'spoken languages'],
  ask: ['ask me about', 'ask about', 'expertise', 'skills', 'topics', 'knows about'],
  job: ['about', 'bio', 'description', 'what they do', 'what i do', 'responsibilities', 'job in their own words', 'job description']
};

const tidyHead = (head: string) => fold(head).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

export type Mapping = (ColumnKey | '')[];

/** Guesses what each column holds from its heading. A list without headings
 * is read as name, title, team, boss. */
export function guessColumns(rows: string[][]): { mapping: Mapping; hasHead: boolean } {
  const head = rows[0] ?? [];
  const used = new Set<ColumnKey>();
  const mapping: Mapping = head.map((cell) => {
    const text = tidyHead(cell);
    const key = columnKeys.find((k) => !used.has(k) && known[k].includes(text));
    if (key) used.add(key);
    return key ?? '';
  });
  // Second look for the headings nothing matched exactly.
  head.forEach((cell, i) => {
    if (mapping[i]) return;
    const text = ` ${tidyHead(cell)} `;
    const key = columnKeys.find(
      (k) => !used.has(k) && known[k].some((item) => item.length > 3 && text.includes(` ${item} `))
    );
    if (key) {
      used.add(key);
      mapping[i] = key;
    }
  });
  const found = mapping.filter(Boolean).length;
  if (used.has('name') || used.has('first') || (found >= 2 && used.has('email')))
    return { mapping, hasHead: true };
  const width = Math.max(0, ...rows.slice(0, 20).map((row) => row.length));
  const plain: Mapping = Array.from({ length: width }, () => '' as const);
  const body = rows.slice(0, 40);
  const emails = Array.from({ length: width }, (_, i) =>
    body.filter((row) => /^\S+@\S+\.\S+$/.test(row[i] ?? '')).length
  );
  const mail = emails.findIndex((count) => count > body.length / 2);
  if (mail >= 0) plain[mail] = 'email';
  const order: ColumnKey[] = ['name', 'title', 'team', 'boss'];
  for (let i = 0; i < width && order.length; i++) if (!plain[i]) plain[i] = order.shift()!;
  return { mapping: plain, hasHead: false };
}
