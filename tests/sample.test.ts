import { describe, expect, it } from 'vitest';
import { ask } from '~/org/ask';
import { chain, sayChain } from '~/org/chain';
import { checkChart } from '~/org/draft';
import { chartAt, endOfDay } from '~/org/history';
import { indexOf } from '~/org/query';
import { templates } from '~/org/templates';
import { searchPeople } from '~/org/search';
import { sample } from '~/sample';

const { chart, changes } = sample('2026-12-29');
const people = Object.values(chart.person);

describe('the sample company', () => {
  it('has the shapes the brief asks for and keeps every rule', () => {
    expect(checkChart(chart)).toBeNull();
    expect(people).toHaveLength(118);
    expect(people.filter((p) => p.leave)).toHaveLength(3);
    expect(people.filter((p) => p.kind === 'contractor').length).toBeGreaterThan(2);
    const shared = Object.values(chart.role).find((role) => role.title === 'Seasonal Deckhand')!;
    expect(Object.values(chart.seat).filter((seat) => seat.roleId === shared.id)).toHaveLength(9);
    expect(indexOf(chart).dotted.get('tomas')).toHaveLength(1);
    expect(indexOf(chart).leads.get('renata')).toHaveLength(2);
    expect(Object.keys(chart.job).length).toBeGreaterThan(0);
    for (const p of people)
      expect([p.job, p.ask.length, p.place, p.hours, p.start].every(Boolean), p.name).toBe(true);
    expect(new Set(people.map((p) => p.photo).filter(Boolean)).size).toBe(people.filter((p) => p.photo).length);
  });

  it('shows a whole, valid chart on every earlier date', () => {
    for (const day of ['2026-01-01', '2026-03-05', '2026-03-07', '2026-03-10', '2026-06-02', '2026-10-13'])
      expect(checkChart(chartAt(chart, changes, endOfDay(day))), day).toBeNull();
    expect(chartAt(chart, changes, endOfDay('2026-03-05')).person.walter?.name).toBe('Walter Bloom');
    expect(chart.person.walter).toBeUndefined();
  });

  it('answers questions with a reason', () => {
    const refund = ask(chart, 'refund');
    expect(refund.map((a) => a.id)).toContain('marisol');
    expect(refund.map((a) => a.id)).toContain('yara');
    expect(ask(chart, 'broken radar')[0]).toMatchObject({ id: 'keiko', reason: expect.stringContaining('broken radar') });
    expect(ask(chart, 'who can help me with a leaking engine').length).toBeGreaterThan(0);
    expect(ask(chart, 'xyzzy')).toEqual([]);
  });

  it('finds people in spite of typos and accents', () => {
    expect(searchPeople(chart, { q: 'tomas reyes' })[0]?.id).toBe('tomas');
    expect(searchPeople(chart, { q: 'Sorlie' })[0]?.id).toBe('ingrid');
    expect(searchPeople(chart, { q: 'achterburg' })[0]?.id).toBe('devon');
  });

  it('joins any 2 people', () => {
    const steps = chain(chart, 'marisol', 'keiko')!;
    expect(steps[0]!.from).toBe('marisol');
    expect(steps.at(-1)!.to).toBe('keiko');
    expect(sayChain(chart, 'marisol', 'keiko', steps)).toContain('Naomi');
    for (const a of people.slice(0, 20)) for (const b of people.slice(90)) expect(chain(chart, a.id, b.id)).not.toBeNull();
  });
});

describe('templates', () => {
  it.each(templates.map((t) => [t.slug, t] as const))('%s keeps every rule', (_, template) => {
    expect(checkChart(template.chart)).toBeNull();
    expect(Object.keys(template.chart.job).length).toBeGreaterThan(8);
  });
});
