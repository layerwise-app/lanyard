import { readFileSync } from 'node:fs';
import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { drawPlan, seats, toScreen } from '~/draw/plan';
import { fitPlan, layoutPlan } from '~/draw/plan-layout';
import { SvgPainter } from '~/draw/svg';
import { drawTree, nodeText } from '~/draw/tree';
import { plate } from '~/draw/plate';
import { layoutTree, nodeH, nodeW } from '~/draw/tree-layout';
import { fitTree } from '~/draw/view';
import { cleanChart, cleanPatches } from '~/org/clean';
import { chartCsv } from '~/org/csv';
import { applyPatches, checkChart, invert } from '~/org/draft';
import { chartAt, undoPatches } from '~/org/history';
import { guessColumns } from '~/org/import/columns';
import { type ImportInput, planImport } from '~/org/import/plan';
import { readCells, safeCell } from '~/org/import/table';
import { readXlsx } from '~/org/import/xlsx';
import { type Op, applyOps } from '~/org/ops';
import { indexOf } from '~/org/query';
import { compare, laySheet, sheetOps } from '~/org/sheet';
import { cleanText } from '~/org/text';
import { type Change, type Chart, emptyChart } from '~/org/types';
import { sample } from '~/sample';
import { config } from '~/lanyard.config';
import { randomCompany } from './random';

const { chart: tolliver } = sample('2026-12-29');
const importText = (chart: Chart, text: string, more: Partial<ImportInput> = {}) => {
  const rows = readCells(text);
  return planImport(chart, { rows, ...guessColumns(rows), fixes: {}, removeMissing: false, ...more });
};
const stops = (plan: { problems: { kind: string; what: string; say: string }[] }) => plan.problems.filter((p) => p.kind === 'stop');

/** a0 reports to a1 reports to a2 … */
function ladder(depth: number): Chart {
  let chart = applyOps(emptyChart('Ladder'), [{ op: 'addTeam', id: 't', name: 'All', parentId: '', leadId: '' }]).chart;
  chart = applyOps(chart, Array.from({ length: depth }, (_, i): Op => ({ op: 'addPerson', id: `a${depth - 1 - i}`, person: { name: `Person ${depth - 1 - i}` }, teamId: 't', title: 'Step', bossId: i ? `a${depth - i}` : '' }))).chart;
  return chart;
}

describe('circles', () => {
  it.each([1, 2, 3, 10, 80])('refuses a circle of %i and names everyone in it', (depth) => {
    const chart = ladder(depth);
    const top = `a${depth - 1}`;
    const make = () => applyOps(chart, [{ op: 'setBoss', id: top, bossId: 'a0' }]);
    expect(make).toThrow(depth === 1 ? 'Person 0 can’t be their own boss.' : /circle/);
    if (depth > 1) for (let i = 0; i < depth; i++) expect(make).toThrow(`Person ${i}`);
  });
  it('counts dotted lines too, and teams inside themselves', () => {
    const chart = ladder(4);
    expect(() => applyOps(chart, [{ op: 'addDotted', id: 'a3', bossId: 'a0', note: '' }])).toThrow(/circle/);
    const teams = applyOps(chart, [{ op: 'addTeam', id: 'u', name: 'Under', parentId: 't', leadId: '' }]).chart;
    expect(() => applyOps(teams, [{ op: 'moveTeam', id: 't', parentId: 'u' }])).toThrow(/can’t move into/);
  });
});

describe('200 random companies', () => {
  const companies = Array.from({ length: 200 }, (_, seed) => randomCompany(seed));
  it('are valid', () => {
    for (const chart of companies) expect(checkChart(chart)).toBeNull();
  });
  it.each([1.7, 0.62])('the plan holds everyone exactly once (shape %f)', (ratio) => {
    for (const chart of companies) {
      const layout = layoutPlan(chart, ratio);
      const main = layout.rooms.flatMap((room) => room.spots.filter((s) => s.kind === 'person' || s.kind === 'job').map((s) => s.id));
      const expected = [...Object.keys(chart.person), ...Object.keys(chart.job)];
      expect(main.length, chart.company.company!.name).toBe(expected.length);
      expect(new Set(main)).toEqual(new Set(expected));
      const seconds = layout.rooms.flatMap((room) => room.spots.filter((s) => s.kind === 'second'));
      expect(seconds.length).toBe(Object.values(chart.seat).filter((s) => !s.main).length);
      for (const room of layout.rooms) {
        expect(room.x + room.w).toBeLessThanOrEqual(layout.w + 1);
        expect(room.y + room.h).toBeLessThanOrEqual(layout.h + 1);
      }
      for (const [i, a] of layout.rooms.entries())
        for (const b of layout.rooms.slice(i + 1))
          expect(a.x + a.w <= b.x + 0.01 || b.x + b.w <= a.x + 0.01 || a.y + a.h <= b.y + 0.01 || b.y + b.h <= a.y + 0.01, `${a.name} and ${b.name}`).toBe(true);
    }
  });
  it('people never leave their room or touch each other, at any zoom', () => {
    for (const chart of companies.slice(0, 80)) {
      const layout = layoutPlan(chart, 1.7);
      for (const k of [0.12, 0.3, 0.7, 1.5])
        for (const room of layout.rooms) {
          const view = { k, x: 0, y: 0 };
          const box = toScreen(room, view);
          const places = seats(room, view);
          expect(plate(room, box.w, box.h, k).h).toBeLessThan(box.h);
          for (const [i, a] of places.entries()) {
            expect(a.x + a.w).toBeLessThanOrEqual(box.x + box.w + 0.01);
            expect(a.y + a.h).toBeLessThanOrEqual(box.y + box.h + 0.01);
            const next = places[i + 1];
            if (next && Math.abs(next.y - a.y) < 0.01) expect(a.x + a.w).toBeLessThanOrEqual(next.x + 0.01);
          }
        }
    }
  });
  it('the tree holds everyone exactly once, and no 2 boxes touch', () => {
    for (const chart of companies) {
      const tree = layoutTree(chart);
      const ids = tree.nodes.map((node) => node.id);
      const expected = [...Object.keys(chart.person), ...Object.keys(chart.job)];
      expect(ids.length).toBe(expected.length);
      expect(new Set(ids)).toEqual(new Set(expected));
      const sorted = [...tree.nodes].sort((a, b) => a.x - b.x);
      sorted.forEach((a, i) => {
        for (let j = i + 1; j < sorted.length && sorted[j]!.x < a.x + nodeW - 0.01; j++)
          expect(Math.abs(sorted[j]!.y - a.y)).toBeGreaterThanOrEqual(nodeH - 0.01);
      });
    }
  });
  it('a box in the tree shows a 45-letter job title in full', () => {
    for (const title of ['Assistant Terminal Supervisor, Nights and Sto', 'Senior Vice President of Customer Experiences']) {
      expect(title).toHaveLength(45);
      expect(nodeText('Maximiliana Featherstonehaugh', title, 142, 'Contractor').some((line) => line.text.endsWith('…'))).toBe(false);
    }
  });
});

describe('import', () => {
  const head = 'Name\tJob title\tTeam\tManager\tEmail\tStart date\n';
  it('keeps doubled names apart, and asks when 1 of them is a boss', () => {
    const plan = importText(emptyChart('X'), `${head}Ruth Bell\tCEO\tTop\t\nChris Lee\tEngineer\tYard\tRuth Bell\nChris Lee\tCaptain\tBoats\tRuth Bell\nAna Paz\tMate\tBoats\tChris Lee`);
    expect(plan.added).toHaveLength(4);
    expect(plan.problems.find((p) => p.what === 'same-name')?.say).toContain('2 people are named Chris Lee: row 3, Engineer and row 4, Captain');
    const unclear = plan.problems.find((p) => p.what === 'boss-unclear')!;
    expect(unclear.fix!.choices).toHaveLength(2);
    const fixed = importText(emptyChart('X'), `${head}Ruth Bell\tCEO\tTop\t\nChris Lee\tEngineer\tYard\tRuth Bell\nChris Lee\tCaptain\tBoats\tRuth Bell\nAna Paz\tMate\tBoats\tChris Lee`, { fixes: { '5:boss': '=row:4' } });
    expect(stops(fixed)).toEqual([]);
    const { managerOf, titleOf } = indexOf(fixed.chart);
    const ana = Object.values(fixed.chart.person).find((p) => p.name === 'Ana Paz')!;
    expect(titleOf(managerOf(ana.id))).toBe('Captain');
  });
  it('names a boss who isn’t on the list and suggests the likely one', () => {
    const plan = importText(emptyChart('X'), `${head}Priya Nair\tCEO\tTop\t\nBo Li\tClerk\tTop\tPria Nair`);
    expect(stops(plan)[0]!.say).toBe('Row 3: Bo Li reports to “Pria Nair”, who isn’t on the list. Did you mean Priya Nair?');
  });
  it('names a circle', () => {
    const plan = importText(emptyChart('X'), `${head}Ana\tA\tT\tCy\nBo\tB\tT\tAna\nCy\tC\tT\tBo`);
    expect(stops(plan)).toHaveLength(1);
    expect(stops(plan)[0]!.say).toContain('Ana → Cy → Bo → Ana');
    expect(checkChart(plan.chart)).toBeNull();
  });
  it('drops nothing silently: every row is a person, a job, or a problem', () => {
    const plan = importText(emptyChart('X'), `${head}Ana\tA\tT\t\n\tNo Name\tT\tAna\nOpen\tCook\tT\tAna\nBo\tB\tT\tAna\tnot-an-email\t99/99/2020`);
    expect(plan.counted.people + plan.counted.jobs + plan.counted.waiting).toBe(plan.counted.rows);
    expect(plan.problems.map((p) => p.what)).toEqual(expect.arrayContaining(['no-name', 'open', 'value']));
    expect(plan.problems.filter((p) => p.what === 'value')).toHaveLength(2);
  });
  it('a second run updates people instead of doubling them, and lists who is missing', () => {
    const first = importText(emptyChart('X'), `${head}Ana Paz\tCEO\tTop\t\tana@x.co\nBo Li\tClerk\tDesk\tAna Paz\nCy Oz\tClerk\tDesk\tAna Paz`);
    const again = importText(first.chart, `${head}Ana Paz\tCEO\tTop\t\tana@x.co\nBo Li\tClerk\tDesk\tAna Paz\nCy Oz\tClerk\tDesk\tAna Paz`);
    expect(again.patches).toEqual([]);
    expect(again.same).toBe(3);
    const later = importText(first.chart, `${head}Ana Paz-Ruiz\tCEO\tTop\t\tana@x.co\nBo Li\tLead Clerk\tDesk\tAna Paz-Ruiz\nDi Fo\tClerk\tDesk\tBo Li`);
    expect(later.added).toEqual(['Di Fo']);
    expect(later.updated).toEqual([{ name: 'Ana Paz-Ruiz', fields: ['name'] }, { name: 'Bo Li', fields: ['job title'] }]);
    expect(later.missing.map((p) => p.name)).toEqual(['Cy Oz']);
    expect(Object.keys(later.chart.person)).toHaveLength(4);
    const cut = planImport(first.chart, { ...inputOf(`${head}Ana Paz\tCEO\tTop\t\tana@x.co\nBo Li\tClerk\tDesk\tAna Paz`), removeMissing: true });
    expect(Object.keys(cut.chart.person)).toHaveLength(2);
    expect(checkChart(cut.chart)).toBeNull();
  });
  it('reads 1,000 rows in under 3 seconds and keeps all of them', () => {
    const rows = Array.from({ length: 1000 }, (_, i) => `Person ${i}\tJob ${i % 40}\tTeam ${i % 60}\t${i ? `Person ${Math.floor((i - 1) / 8)}` : ''}\tp${i}@x.co\t5/14/2020`);
    const start = performance.now();
    const plan = importText(emptyChart('Big'), head + rows.join('\n'));
    expect(performance.now() - start).toBeLessThan(3000);
    expect(stops(plan)).toEqual([]);
    expect(Object.keys(plan.chart.person)).toHaveLength(1000);
    expect(checkChart(plan.chart)).toBeNull();
    expect(importText(plan.chart, head + rows.join('\n')).patches).toEqual([]);
  });
  it('makes teams from bosses when the list has none', () => {
    const plan = importText(emptyChart('X'), 'Name,Title,Manager\nAna Paz,CEO,\nBo Li,Head of Sales,Ana Paz\nCy Oz,Seller,Bo Li');
    expect(Object.values(plan.chart.team).map((t) => t.name).sort()).toEqual(['Ana’s team', 'Sales']);
  });
  it('reads an XLSX file with shared text, dates, and formulas', () => {
    const sheet = '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="inlineStr"><is><t>Start date</t></is></c></row><row r="2"><c r="A2" t="s"><v>1</v></c><c r="B2" s="1"><v>46156</v></c></row><row r="3"><c r="B3" s="1"/><c r="A3" t="str"><f>A2</f><v>Bo &amp; Co</v></c></row></sheetData></worksheet>';
    const file = zipSync({
      'xl/workbook.xml': strToU8('<workbook/>'),
      'xl/sharedStrings.xml': strToU8('<sst><si><t>Name</t></si><si><r><t>Ana </t></r><r><t>Paz</t></r></si></sst>'),
      'xl/styles.xml': strToU8('<styleSheet><cellXfs><xf numFmtId="0"/><xf numFmtId="14"/></cellXfs></styleSheet>'),
      'xl/worksheets/sheet1.xml': strToU8(sheet)
    });
    expect(readXlsx(file)).toEqual([['Name', 'Start date'], ['Ana Paz', '2026-05-14'], ['Bo & Co', '']]);
    expect(() => readXlsx(strToU8('not a zip'))).toThrow(/can’t be read/);
  });
});
const inputOf = (text: string): ImportInput => {
  const rows = readCells(text);
  return { rows, ...guessColumns(rows), fixes: {}, removeMissing: false };
};

describe('CSV', () => {
  it('never starts a cell with a formula', () => {
    for (const bad of ['=1+1', '+1', '-1', '@SUM(A1)', '\t=1', '\r=1', ' =1', '|cmd', '%0A=1']) expect(safeCell(bad)).toMatch(/^"?'/);
    const chart = structuredClone(tolliver);
    chart.person.ruth!.job = '=HYPERLINK("http://x","y")';
    const cells = readCells(chartCsv(chart)).flat();
    expect(cells.filter((cell) => /^[=+\-@\t\r]/.test(cell))).toEqual([]);
    expect(cells).toContain('\'=HYPERLINK("http://x","y")');
  });
  it('comes back in without changing anything', () => {
    const rows = readCells(chartCsv(tolliver));
    const plan = planImport(tolliver, { rows, ...guessColumns(rows), fixes: {}, removeMissing: false });
    expect(stops(plan)).toEqual([]);
    expect(plan.added).toEqual([]);
    expect(plan.updated).toEqual([]);
    expect(plan.missing).toEqual([]);
  });
});

describe('what-if sheets', () => {
  const move = (id: string, op: Op) => ({ id, op });
  it('never touch the real chart', () => {
    const before = JSON.stringify(tolliver);
    const moves = [
      move('1', { op: 'moveTeam', id: 'dispatch', parentId: 'terminals', was: { parentId: 'marine' } }),
      move('2', { op: 'movePerson', id: 'joel', teamId: 'alder', bossId: 'callum', was: { teamId: 'heron', bossId: 'amara' } })
    ];
    const laid = laySheet(tolliver, moves);
    expect(laid.problems).toEqual([]);
    expect(JSON.stringify(tolliver)).toBe(before);
    const diff = compare(tolliver, laid.chart);
    expect(diff.bosses.map((b) => b.id).sort()).toEqual(['bettina', 'joel']);
  });
  it('point out a manager with too many people, an empty team, and a circle', () => {
    const everyone = indexOf(tolliver).membersOf('parts').map((p, i) => move(`e${i}`, { op: 'movePerson', id: p.id, teamId: 'hull', bossId: 'santiago' }));
    const more = indexOf(tolliver).membersOf('engines').slice(1).map((p, i) => move(`m${i}`, { op: 'setBoss', id: p.id, bossId: 'santiago' }));
    const extra = indexOf(tolliver).membersOf('accounts').map((p, i) => move(`x${i}`, { op: 'setBoss', id: p.id, bossId: 'santiago' }));
    const diff = compare(tolliver, laySheet(tolliver, [...everyone, ...more, ...extra]).chart);
    expect(diff.empty.map((t) => t.id)).toContain('parts');
    expect(diff.heavy[0]).toMatchObject({ id: 'santiago', over: true });
    const circle = laySheet(tolliver, [move('c', { op: 'setBoss', id: 'ruth', bossId: 'joel' })]);
    expect(circle.problems[0]).toMatchObject({ kind: 'stop' });
    expect(circle.chart).toBe(tolliver);
  });
  it('become real on a chart that has changed since, or say why they can’t', () => {
    const moves = [move('1', { op: 'movePerson', id: 'joel', teamId: 'alder', bossId: 'callum', was: { teamId: 'heron', bossId: 'amara' } })];
    const renamed = applyOps(tolliver, [{ op: 'setTitle', id: 'joel', title: 'Chief Engineer' }, { op: 'removePerson', id: 'sadie' }]).chart;
    const real = applyOps(renamed, sheetOps(renamed, moves)).chart;
    expect(indexOf(real).titleOf('joel')).toBe('Chief Engineer');
    expect(indexOf(real).teamOf('joel')!.id).toBe('alder');
    expect(real.person.sadie).toBeUndefined();
    const moved = applyOps(tolliver, [{ op: 'movePerson', id: 'joel', teamId: 'tansy', bossId: 'yusuf' }]).chart;
    expect(laySheet(moved, moves).problems[0]).toMatchObject({ kind: 'note' });
    const gone = applyOps(tolliver, [{ op: 'removePerson', id: 'joel' }]).chart;
    expect(() => sheetOps(gone, moves)).toThrow(/no longer in the chart/);
  });
});

describe('history', () => {
  const steps: Op[][] = [
    [{ op: 'editPerson', id: 'keiko', set: { hours: 'Never' } }],
    [{ op: 'removePerson', id: 'ingrid' }],
    [{ op: 'moveTeam', id: 'dispatch', parentId: 'office' }],
    [{ op: 'fillJob', id: 'job-knappa', personId: 'new', name: 'Nora New' }],
    [{ op: 'removeTeam', id: 'parts' }]
  ];
  const changes: Change[] = [];
  const states = [tolliver];
  steps.forEach((ops, i) => {
    const done = applyOps(states.at(-1)!, ops);
    states.push(done.chart);
    changes.push({ id: `c${i}`, seq: i + 1, at: `2026-0${i + 1}-15T12:00:00.000Z`, by: 'x', say: done.say, patches: done.patches });
  });
  it('shows the chart on any earlier date', () => {
    states.slice(0, -1).forEach((state, i) => {
      expect(chartAt(states.at(-1)!, changes, `2026-0${i + 1}-01T00:00:00Z`)).toEqual(state);
    });
  });
  it('undoes any change, and refuses when the same thing changed again', () => {
    changes.forEach((change, i) => expect(applyPatches(states[i + 1]!, undoPatches(states[i + 1]!, change))).toEqual(states[i]));
    const twice = applyOps(states[1]!, [{ op: 'editPerson', id: 'keiko', set: { hours: 'Always' } }]).chart;
    expect(() => undoPatches(twice, changes[0]!)).toThrow(/changed again/);
    expect(applyPatches(applyPatches(tolliver, changes[1]!.patches), invert(changes[1]!.patches))).toEqual(tolliver);
  });
  it('an undo that would make a circle is refused', () => {
    let chart = ladder(3);
    const first = applyOps(chart, [{ op: 'setBoss', id: 'a0', bossId: 'a2' }]);
    chart = applyOps(first.chart, [{ op: 'setBoss', id: 'a1', bossId: 'a0' }]).chart;
    expect(() => undoPatches(chart, { id: 'x', seq: 1, at: '', by: '', say: '', patches: first.patches })).toThrow(/circle/);
  });
});

describe('scripts', () => {
  const nasty = '<img src=x onerror=alert(1)><script>alert(2)</script>Eve "><svg onload=alert(3)>';
  it('are taken out of what people type', () => {
    expect(cleanText('<script>alert(1)</script>Ana')).toBe('Ana');
    expect(cleanText('a < b and b > c')).toBe('a < b and b > c');
    expect(cleanText(nasty)).not.toMatch(/<|script|onerror=/);
    expect(cleanText('\u202eevil\u0000')).toBe('evil');
  });
  it('can’t get into a picture, even from data that skipped the forms', () => {
    const chart = structuredClone(tolliver);
    chart.person.ruth!.name = nasty;
    chart.person.priya!.photo = 'x" onload="alert(1)';
    chart.team.bridge!.name = '<script>';
    const plan = new SvgPainter();
    drawPlan(plan, chart, layoutPlan(chart, 1.7), { k: 1.3, x: 0, y: 0 });
    const tree = new SvgPainter();
    drawTree(tree, chart, layoutTree(chart), { k: 1, x: 0, y: 0 });
    for (const svg of [plan.file(10, 10, nasty), tree.file(10, 10, nasty)]) {
      expect(svg).not.toMatch(/<script|<img|<svg onload|" onload=/);
      expect(svg).toContain('&#60;');
    }
  });
  it('and strange addresses don’t survive an upload', () => {
    const dirty = structuredClone(tolliver) as Chart;
    dirty.person.ruth!.photo = 'https://evil.example/x.png';
    dirty.person.ruth!.job = nasty;
    (dirty.person.ruth as unknown as Record<string, unknown>).extra = 'x';
    const clean = cleanChart(dirty);
    expect(clean.person.ruth!.photo).toBe('');
    expect(clean.person.ruth!.job).not.toContain('<');
    expect(clean.person.ruth).not.toHaveProperty('extra');
    expect(cleanPatches([{ t: 'user', id: 'x', a: {}, b: null }, { t: 'person', id: 'x', a: { name: nasty }, b: {} }])[0]!.a!.name).not.toContain('<');
  });
});

describe('drawing', () => {
  it('fits any size of company in the window', () => {
    for (const size of [6, 40, 118, 1000]) {
      const chart = randomCompany(size, size);
      const started = performance.now();
      const layout = layoutPlan(chart, 1.7);
      const view = fitPlan(layout, 1440, 760);
      expect(layout.w * view.k).toBeLessThan(1440);
      expect(layout.h * view.k).toBeLessThan(760);
      const tree = layoutTree(chart);
      const t = fitTree(tree, 1440, 760);
      expect(tree.w * t.k).toBeLessThanOrEqual(1440);
      expect(performance.now() - started).toBeLessThan(2500);
    }
  });
  it('uses the colors and fonts from the config file', () => {
    const css = readFileSync('src/styles/design-system.css', 'utf8').toLowerCase();
    for (const [name, color] of Object.entries(config.colors)) expect(css).toContain(`--${name}: ${color};`);
    for (const font of [config.fonts.display, config.fonts.body]) expect(css).toContain(`'${font.toLowerCase()}'`);
  });
});
