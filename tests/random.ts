import { type Chart, emptyChart } from '~/org/types';

/** A small seeded generator, so a failure can be repeated. */
export function dice(seed: number) {
  let a = seed + 0x6d2b79f5;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const first = ['Ana', 'Bjørn', 'Chris', 'Dee', 'Eun-ji', 'Fay', 'Gil', 'Hua', 'Íñigo', 'Jo', 'Maximiliana-Theodora'];
const last = ['Lee', 'Nair', 'O’Brien', 'Van der Westhuizen', 'Ng', 'Sørlie', 'Featherstonehaugh', 'Paz'];
const titles = ['Clerk', 'Assistant Terminal Supervisor, Nights and So', 'Engineer', 'Head of Everything Else', 'Driver'];

/** A valid company of any shape: several tops, deep chains, open jobs, second
 * roles, dotted lines, and teams with nobody in them. */
export function randomCompany(seed: number, size = 0): Chart {
  const roll = dice(seed);
  const pick = <T>(list: T[]): T => list[Math.floor(roll() * list.length)]!;
  const n = size || 1 + Math.floor(roll() ** 2 * 140);
  const chart = emptyChart(`Company ${seed}`);
  const teams = Math.max(1, Math.round(n / (2 + roll() * 9)));
  for (let i = 0; i < teams; i++)
    chart.team[`t${i}`] = { id: `t${i}`, name: `${pick(titles)} ${i}`, parentId: i && roll() < 0.75 ? `t${Math.floor(roll() * i)}` : '', leadId: '', about: '', order: i, floor: '', interim: '' };
  const nodes: string[] = [];
  const boss = (id: string) => {
    if (nodes.length && roll() < 0.96) {
      const to = pick(roll() < 0.7 ? nodes.slice(0, Math.ceil(nodes.length / 4)) : nodes);
      chart.line[`l-${id}`] = { id: `l-${id}`, from: id, to, kind: 'main', note: '' };
      const other = pick(nodes);
      if (roll() < 0.08 && other !== to) chart.line[`d-${id}`] = { id: `d-${id}`, from: id, to: other, kind: 'dotted', note: '' };
    }
    nodes.push(id);
  };
  for (let i = 0; i < n; i++) {
    const id = `p${i}`;
    const teamId = i < teams && roll() < 0.9 ? `t${i}` : `t${Math.floor(roll() * teams)}`;
    chart.person[id] = {
      id, name: `${pick(first)} ${pick(last)}`, kind: roll() < 0.1 ? 'contractor' : 'employee', job: 'I do things.', ask: ['things'], place: '', hours: '', start: '', languages: [],
      email: `p${i}@example.com`, phone: '', birthday: '', leave: roll() < 0.03 ? { until: '', cover: '' } : null, employeeId: `E${i}`, photo: '', photoAlt: '', meet: []
    };
    chart.role[`r${i}`] = { id: `r${i}`, teamId, title: pick(titles) };
    chart.seat[`s${i}`] = { id: `s${i}`, roleId: `r${i}`, personId: id, main: true, order: i };
    if (!chart.team[teamId]!.leadId) chart.team[teamId]!.leadId = id;
    if (roll() < 0.05) {
      const second = `t${Math.floor(roll() * teams)}`;
      if (second !== teamId) {
        chart.role[`r${i}b`] = { id: `r${i}b`, teamId: second, title: 'Second role' };
        chart.seat[`s${i}b`] = { id: `s${i}b`, roleId: `r${i}b`, personId: id, main: false, order: i };
      }
    }
    boss(id);
    if (roll() < 0.06) {
      chart.job[`j${i}`] = { id: `j${i}`, teamId, title: pick(titles), note: '', since: '', order: i };
      boss(`j${i}`);
    }
  }
  return chart;
}
