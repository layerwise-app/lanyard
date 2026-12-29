/** Splits pasted or uploaded text into cells. Reads tabs (a paste from a
 * spreadsheet), commas, and semicolons, with quoted cells. */
export function readCells(text: string): string[][] {
  const clean = text.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n');
  const mark = findMark(clean);
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < clean.length; i++) {
    const char = clean[i]!;
    if (quoted) {
      if (char !== '"') cell += char;
      else if (clean[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = false;
    } else if (char === '"' && cell.trim() === '') {
      quoted = true;
      cell = '';
    } else if (char === mark) {
      row.push(cell);
      cell = '';
    } else if (char === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += char;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return tidy(rows);
}

export const tidy = (rows: string[][]): string[][] =>
  rows
    .map((cells) => cells.map((cell) => cell.replace(/\s+/g, ' ').trim()))
    .filter((cells) => cells.some(Boolean));

function findMark(text: string): string {
  const head = text.split('\n').slice(0, 10);
  let best = ',';
  let most = 0;
  for (const mark of ['\t', ',', ';']) {
    const count = head.reduce(
      (sum, line) => sum + line.replace(/"[^"]*"/g, '').split(mark).length - 1,
      0
    );
    // Tabs win ties: "Lee, Chris" has commas inside a tabbed paste.
    if (count > most * (best === '\t' ? 4 : 1)) {
      most = count;
      best = mark;
    }
  }
  return best;
}

/** Spreadsheets run cells that start with these. A leading apostrophe makes
 * them plain text, and our own import takes it off again. */
export const safeCell = (value: string): string => {
  const text = /^[\s]*[=+\-@\t\r|%]/.test(value) ? `'${value}` : value;
  return /[",\n\r\t;']/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
};

export const unsafeCell = (value: string): string =>
  /^'\s*[=+\-@|%]/.test(value) ? value.slice(1) : value;

export const toCsv = (rows: string[][]): string =>
  `\ufeff${rows.map((row) => row.map(safeCell).join(',')).join('\r\n')}\r\n`;
