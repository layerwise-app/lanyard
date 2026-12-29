import { config } from '~/lanyard.config';
import { type Chart, type Floor, emptyChart } from './types';

/** Empty charts to fill in. Every place is an open job: click it and write a
 * name. */
export type Template = {
  slug: string;
  name: string;
  /** For search results and the page head. */
  title: string;
  description: string;
  lead: string;
  good: string[];
  tip: string;
  chart: Chart;
};

type T = { name: string; floor?: Floor; jobs: string[]; teams?: T[]; dotted?: [number, string][] };

/** The first job of a team leads it and reports to the lead of the team above. */
function build(company: string, top: T[]): Chart {
  const chart = emptyChart(company);
  for (const [id, level] of Object.entries(config.levels))
    chart.level[id] = { id: id as keyof typeof config.levels, level };
  let n = 0;
  const byTitle = new Map<string, string>();
  const dotted: [string, string][] = [];
  const add = (team: T, parentId: string, boss: string) => {
    const teamId = `team-${++n}`;
    let lead = '';
    team.jobs.forEach((title, i) => {
      const id = `job-${++n}`;
      chart.job[id] = { id, teamId, title, note: '', since: '', order: i };
      if (!byTitle.has(title)) byTitle.set(title, id);
      const to = lead || boss;
      if (to) chart.line[`line-${id}`] = { id: `line-${id}`, from: id, to, kind: 'main', note: '' };
      if (!lead) lead = id;
      for (const [at, title2] of team.dotted ?? []) if (at === i) dotted.push([id, title2]);
    });
    chart.team[teamId] = { id: teamId, name: team.name, parentId, leadId: lead, about: '', order: n, floor: team.floor ?? '', interim: '' };
    for (const child of team.teams ?? []) add(child, teamId, lead);
  };
  for (const team of top) add(team, '', '');
  for (const [from, title] of dotted) {
    const to = byTitle.get(title);
    if (to) chart.line[`dotted-${from}`] = { id: `dotted-${from}`, from, to, kind: 'dotted', note: '' };
  }
  return chart;
}

const region = (name: string, floor: Floor): T => ({
  name, floor,
  jobs: [`${name} Director`, 'Office Manager'],
  teams: [
    { name: `${name} Sales`, jobs: ['Sales Manager', 'Account Manager', 'Account Manager'] },
    { name: `${name} Service`, jobs: ['Service Manager', 'Service Technician', 'Service Technician', 'Support Agent'] }
  ]
});

const project = (name: string, floor: Floor): T => ({
  name, floor,
  jobs: [`${name} Lead`, 'Designer', 'Engineer', 'Engineer', 'Analyst'],
  dotted: [[1, 'Head of Design'], [2, 'Head of Engineering'], [3, 'Head of Engineering'], [4, 'Head of Research']]
});

export const templates: Template[] = [
  {
    slug: 'small-company',
    name: 'Small company',
    title: 'Small company org chart template',
    description: 'An empty org chart for a company of 5 to 20 people. Fill in the names in your browser and export it to PowerPoint, PDF, or PNG. No account needed.',
    lead: '1 owner, 3 small teams, and nobody more than 2 steps from the top.',
    good: ['5 to 20 people', 'Everyone still knows everyone', 'Some people do 2 jobs'],
    tip: 'Give a person who does 2 jobs a second role instead of a longer job title. They then show up in both rooms.',
    chart: build('Your company', [
      { name: 'Front Office', floor: 'red', jobs: ['Owner', 'Office Manager'], teams: [
        { name: 'Sales', floor: 'yellow', jobs: ['Sales Lead', 'Salesperson', 'Salesperson'] },
        { name: 'Operations', floor: 'white', jobs: ['Operations Lead', 'Operator', 'Operator', 'Driver'] },
        { name: 'Customer Care', floor: 'navy', jobs: ['Customer Care Lead', 'Support Agent', 'Support Agent'] }
      ] }
    ])
  },
  {
    slug: 'departments',
    name: 'Departments',
    title: 'Department org chart template',
    description: 'An empty org chart arranged by department: sales, product, operations, finance, and people. Fill it in, then export it to PowerPoint, PDF, or PNG.',
    lead: 'A leader for each department, and teams inside the departments that need them.',
    good: ['20 to 200 people', 'Work is split by skill', '1 clear boss for each person'],
    tip: 'Start with the department heads. You can paste everyone else from a spreadsheet later, and Lanyard finds their teams.',
    chart: build('Your company', [
      { name: 'Leadership', floor: 'red', jobs: ['Chief Executive', 'Chief of Staff'], teams: [
        { name: 'Sales', floor: 'yellow', jobs: ['Head of Sales', 'Sales Planner'], teams: [
          { name: 'New Customers', jobs: ['New Customers Lead', 'Account Executive', 'Account Executive', 'Account Executive'] },
          { name: 'Customer Success', jobs: ['Customer Success Lead', 'Success Manager', 'Success Manager'] }
        ] },
        { name: 'Product', floor: 'white', jobs: ['Head of Product', 'Product Manager'], teams: [
          { name: 'Engineering', jobs: ['Engineering Lead', 'Engineer', 'Engineer', 'Engineer', 'Engineer'] },
          { name: 'Design', jobs: ['Design Lead', 'Designer', 'Designer'] }
        ] },
        { name: 'Operations', floor: 'navy', jobs: ['Head of Operations', 'Operations Planner', 'Buyer', 'Warehouse Lead', 'Shipping Clerk'] },
        { name: 'Finance', floor: 'white', jobs: ['Head of Finance', 'Accountant', 'Payroll Specialist'] },
        { name: 'People', floor: 'yellow', jobs: ['Head of People', 'Recruiter', 'People Partner'] }
      ] }
    ])
  },
  {
    slug: 'regions',
    name: 'Regions',
    title: 'Regional org chart template',
    description: 'An empty org chart arranged by region, with the same teams in each one and a shared head office. Fill it in and export it to PowerPoint, PDF, or PNG.',
    lead: 'The same teams repeated in each region, with a shared head office.',
    good: ['Several offices or territories', 'Each region runs its own day', 'Head office sets the rules'],
    tip: 'Give each region its places and time zones in Settings, so everyone sees the right local time.',
    chart: build('Your company', [
      { name: 'Head Office', floor: 'red', jobs: ['Chief Executive', 'Head of Finance', 'Head of People', 'Head of Marketing'], teams: [
        region('North', 'yellow'), region('South', 'white'), region('West', 'navy')
      ] }
    ])
  },
  {
    slug: 'matrix',
    name: 'Matrix',
    title: 'Matrix org chart template',
    description: 'An empty matrix org chart: people report to a project lead, with a dotted line to the head of their craft. Fill it in and export it to PowerPoint, PDF, or PNG.',
    lead: 'People work in project teams and keep a dotted line to the head of their craft.',
    good: ['Project work across skills', '2 bosses for many people', 'Consulting, design, and engineering'],
    tip: 'The solid line goes to whoever decides what the person does this week. The dotted line goes to whoever helps them get better at it.',
    chart: build('Your company', [
      { name: 'Leadership', floor: 'red', jobs: ['Managing Director', 'Program Manager'], teams: [
        { name: 'Heads of Craft', floor: 'yellow', jobs: ['Head of Engineering', 'Head of Design', 'Head of Research'] },
        project('Project A', 'white'), project('Project B', 'navy'), project('Project C', 'white')
      ] }
    ])
  },
  {
    slug: 'nonprofit',
    name: 'Nonprofit with a board',
    title: 'Nonprofit org chart template with a board',
    description: 'An empty nonprofit org chart with a board of directors, an executive director, programs, fundraising, and volunteers. Fill it in and export it as a slide or PDF.',
    lead: 'A board above an executive director, with programs, fundraising, and volunteers.',
    good: ['A board that oversees the work', 'Programs with their own staff', 'Volunteers next to staff'],
    tip: 'Mark volunteers as seasonal, or give them a shared role, so the board can tell staff from volunteers at a glance.',
    chart: build('Your organization', [
      { name: 'Board of Directors', floor: 'navy', jobs: ['Board Chair', 'Vice Chair', 'Treasurer', 'Secretary', 'Board Member', 'Board Member'], teams: [
        { name: 'Executive Office', floor: 'red', jobs: ['Executive Director', 'Executive Assistant'], teams: [
          { name: 'Programs', floor: 'white', jobs: ['Programs Director', 'Program Coordinator', 'Program Coordinator', 'Outreach Worker'] },
          { name: 'Fundraising', floor: 'yellow', jobs: ['Fundraising Director', 'Grant Writer', 'Events Coordinator'] },
          { name: 'Finance and Office', floor: 'white', jobs: ['Finance Manager', 'Bookkeeper'] },
          { name: 'Volunteers', floor: 'white', jobs: ['Volunteer Coordinator', 'Volunteer', 'Volunteer', 'Volunteer', 'Volunteer'] }
        ] }
      ] }
    ])
  }
];
