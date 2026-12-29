import { strFromU8, unzipSync } from 'fflate';
import { OrgError } from '../types';
import { tidy } from './table';

/** Reads the first sheet with cells in it from an XLSX file. */
export function readXlsx(bytes: Uint8Array): string[][] {
  let files: Record<string, Uint8Array>;
  let total = 0;
  try {
    files = unzipSync(bytes, {
      filter: (file) => {
        if (!/^xl\/(workbook\.xml|sharedStrings\.xml|styles\.xml|worksheets\/[^/]+\.xml)$/.test(file.name))
          return false;
        total += file.originalSize;
        // A small file can unpack to gigabytes. Real lists never get close.
        if (total > 80 * 1024 * 1024) throw new OrgError('size', 'This file unpacks to too much data.');
        return true;
      }
    });
  } catch (error) {
    if (error instanceof OrgError) throw error;
    throw new OrgError('xlsx', 'This file can’t be read as XLSX. Save it again from your spreadsheet, or paste the cells.');
  }
  const text = (name: string) => (files[name] ? strFromU8(files[name]) : '');
  const shared = all(text('xl/sharedStrings.xml'), 'si').map((item) => runs(item.body));
  const dates = dateStyles(text('xl/styles.xml'));
  const base = /date1904="(1|true)"/.test(text('xl/workbook.xml')) ? 24107 : 25569;
  const sheets = Object.keys(files)
    .filter((name) => name.startsWith('xl/worksheets/'))
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  for (const name of sheets) {
    const rows: string[][] = [];
    for (const row of all(text(name), 'row')) {
      const cells: string[] = [];
      for (const cell of all(row.body, 'c')) {
        const ref = /\br="([A-Z]+)\d+"/.exec(cell.attrs)?.[1];
        const at = ref ? column(ref) : cells.length;
        if (at > 200) continue;
        while (cells.length < at) cells.push('');
        cells[at] = value(cell, shared, dates, base);
      }
      rows.push(cells);
    }
    const clean = tidy(rows.map((cells) => Array.from(cells, (cell) => cell ?? '')));
    if (clean.length) return clean;
  }
  return [];
}

type Node = { attrs: string; body: string };

function all(xml: string, tag: string): Node[] {
  const out: Node[] = [];
  const find = new RegExp(`<(?:\\w+:)?${tag}(\\s[^>]*?)?(?:/>|>([\\s\\S]*?)</(?:\\w+:)?${tag}>)`, 'g');
  for (let hit = find.exec(xml); hit; hit = find.exec(xml))
    out.push({ attrs: hit[1] ?? '', body: hit[2] ?? '' });
  return out;
}

const decode = (value: string): string =>
  value.replace(/&(#x?[0-9a-f]+|\w+);/gi, (whole, name: string) => {
    if (name[0] === '#') {
      const code = name[1]?.toLowerCase() === 'x' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
      return code > 0 && code < 0x110000 ? String.fromCodePoint(code) : '';
    }
    return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[name] ?? whole;
  });

const runs = (xml: string): string =>
  all(xml.replace(/<(?:\w+:)?rPh[\s\S]*?<\/(?:\w+:)?rPh>/g, ''), 't')
    .map((t) => decode(t.body))
    .join('');

const column = (letters: string): number =>
  [...letters].reduce((sum, char) => sum * 26 + char.charCodeAt(0) - 64, 0) - 1;

function value(cell: Node, shared: string[], dates: boolean[], base: number): string {
  const type = /\bt="(\w+)"/.exec(cell.attrs)?.[1];
  if (type === 'inlineStr') return runs(cell.body);
  const raw = decode(all(cell.body, 'v')[0]?.body ?? '');
  if (type === 's') return shared[Number(raw)] ?? '';
  if (type === 'b') return raw === '1' ? 'yes' : 'no';
  if (type === 'e') return '';
  const style = Number(/\bs="(\d+)"/.exec(cell.attrs)?.[1] ?? -1);
  if (!type && dates[style] && raw && !Number.isNaN(Number(raw)))
    return new Date(Math.round((Number(raw) - base) * 864e5)).toISOString().slice(0, 10);
  return raw;
}

function dateStyles(xml: string): boolean[] {
  const own = new Map(
    all(xml, 'numFmt').map((format) => [
      Number(/numFmtId="(\d+)"/.exec(format.attrs)?.[1]),
      /[ymd]/i.test((/formatCode="([^"]*)"/.exec(format.attrs)?.[1] ?? '').replace(/&quot;.*?&quot;|\[[^\]]*\]/g, ''))
    ])
  );
  const formats = /<(?:\w+:)?cellXfs[\s\S]*?<\/(?:\w+:)?cellXfs>/.exec(xml)?.[0] ?? '';
  return [...formats.matchAll(/<(?:\w+:)?xf\s([^>]*)>/g)].map((xf) => {
    const id = Number(/numFmtId="(\d+)"/.exec(xf[1]!)?.[1]);
    return own.get(id) ?? ((id >= 14 && id <= 17) || id === 22 || (id >= 27 && id <= 36) || (id >= 50 && id <= 58));
  });
}
