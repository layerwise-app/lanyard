import { CanvasPainter, Pictures, loadFonts } from '~/draw/canvas';
import { SvgPainter } from '~/draw/svg';
import { measure } from '~/draw/text';
import { config } from '~/lanyard.config';
import { chartCsv } from '~/org/csv';
import { fold } from '~/org/text';
import type { Chart } from '~/org/types';
import type { PdfImages } from './pdf';
import { type PageDrawing, drawPage, makePages } from './pages';

export type Format = 'pdf' | 'png' | 'svg' | 'pptx' | 'csv';
export type ExportWish = { chart: Chart; format: Format; mode: 'plan' | 'tree'; teamId: string; several: boolean; note: string; name: string; photoBase: string };

/** Paper for each format: width over height, and the width in points. */
const papers = {
  pdf: (several: boolean) => (several ? { aspect: 11 / 8.5, width: 792 } : { aspect: 17 / 11, width: 1224 }),
  pptx: () => ({ aspect: 16 / 9, width: 960 }),
  png: () => ({ aspect: 16 / 10, width: 0 }),
  svg: () => ({ aspect: 16 / 10, width: 0 })
};

export const pagesFor = (wish: ExportWish): PageDrawing[] =>
  wish.format === 'csv' ? [] : makePages({ ...wish, aspect: papers[wish.format](wish.several).aspect });

const toBytes = async (canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> =>
  new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('This picture is too large for your browser. Choose several pages.'))), type, quality));

const dataUrl = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

const newCanvas = (w: number, h: number) => {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w));
  canvas.height = Math.max(1, Math.round(h));
  return { canvas, ctx: canvas.getContext('2d')! };
};

export const fileName = (wish: Pick<ExportWish, 'name' | 'mode' | 'format'>): string =>
  `${fold(wish.name).replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'org-chart'}${wish.format === 'csv' ? '-people' : wish.mode === 'tree' ? '-tree' : '-plan'}`;

export async function makeFile(wish: ExportWish): Promise<{ blob: Blob; name: string }> {
  const { chart, format } = wish;
  const name = fileName(wish);
  if (format === 'csv') return { blob: new Blob(['\ufeff', chartCsv(chart, wish.teamId)], { type: 'text/csv;charset=utf-8' }), name: `${name}.csv` };
  await loadFonts();
  const pages = pagesFor(wish);
  const pictures = new Pictures(() => undefined, wish.photoBase);
  const photos = [...new Set(pages.flatMap((page) => Object.values(page.chart.person).map((person) => person.photo)).filter(Boolean))];
  await pictures.load(photos, 240);

  if (format === 'pdf') {
    const { makePdf } = await import('./pdf');
    const bytes = await makePdf(pages, papers.pdf(wish.several).width, wish.name, pdfImages(pictures));
    return { blob: new Blob([bytes as BlobPart], { type: 'application/pdf' }), name: `${name}.pdf` };
  }
  if (format === 'pptx') {
    const { makeSlides } = await import('./pptx');
    const faces = new Map<string, Promise<string>>();
    const face = (id: string) => {
      const person = chart.person[id]!;
      const image = person.photo ? pictures.get(person.photo, 240) : null;
      const key = image ? person.photo : `flag:${person.name}`;
      let made = faces.get(key);
      if (!made) {
        made = (async () => {
          if (!image) return dataUrl(await toBytes(pictures.flag(person.name, 192), 'image/png'));
          const { canvas, ctx } = newCanvas(240, 240);
          ctx.drawImage(image, 0, 0, 240, 240);
          return dataUrl(await toBytes(canvas, 'image/jpeg', 0.88));
        })();
        faces.set(key, made);
      }
      return made;
    };
    return { blob: await makeSlides(pages, wish.name, face), name: `${name}.pptx` };
  }

  const made: Blob[] = [];
  if (format === 'png') {
    for (const page of pages) {
      // Sharp on a big screen, inside what browsers can hold in 1 picture.
      const scale = Math.min(3, Math.max(2, 3840 / page.w), 14000 / Math.max(page.w, page.h), Math.sqrt(9e7 / (page.w * page.h)));
      const { canvas, ctx } = newCanvas(page.w * scale, page.h * scale);
      ctx.scale(scale, scale);
      drawPage(new CanvasPainter(ctx, pictures, scale), page);
      made.push(await toBytes(canvas, 'image/png'));
      canvas.width = 0;
    }
  } else {
    const data = new Map<string, string>();
    for (const photo of photos) {
      const image = pictures.get(photo, 240);
      if (!image) continue;
      const { canvas, ctx } = newCanvas(160, 160);
      ctx.drawImage(image, 0, 0, 160, 160);
      data.set(photo, await dataUrl(await toBytes(canvas, 'image/jpeg', 0.86)));
    }
    const css = await fontCss();
    for (const page of pages) {
      const painter = new SvgPainter({ photos: data });
      drawPage(painter, page);
      made.push(new Blob([painter.file(page.w, page.h, `${page.title}, ${page.sub}`, css)], { type: 'image/svg+xml' }));
    }
  }
  if (made.length === 1) return { blob: made[0]!, name: `${name}.${format}` };
  const { zipSync } = await import('fflate');
  const files: Record<string, Uint8Array> = {};
  for (const [i, blob] of made.entries()) {
    const title = fold(pages[i]!.title).replace(/[^\p{L}\p{N}]+/gu, '-').slice(0, 50);
    files[`${name}/${String(i + 1).padStart(2, '0')}-${title}.${format}`] = new Uint8Array(await blob.arrayBuffer());
  }
  return { blob: new Blob([zipSync(files, { level: format === 'png' ? 0 : 6 }) as BlobPart], { type: 'application/zip' }), name: `${name}.zip` };
}

const pdfImages = (pictures: Pictures): PdfImages => ({
  font: async (path) => (await fetch(path)).arrayBuffer(),
  photo: async (src) => {
    const image = pictures.get(src, 240);
    if (!image) return null;
    const { canvas, ctx } = newCanvas(240, 240);
    ctx.drawImage(image, 0, 0, 240, 240);
    return new Uint8Array(await (await toBytes(canvas, 'image/jpeg', 0.88)).arrayBuffer());
  },
  text: async (value, face, size, fill) => {
    const zoom = 4;
    const w = measure(value, face, size) * 1.3 + 4;
    const h = size * 1.6;
    const { canvas, ctx } = newCanvas(w * zoom, h * zoom);
    ctx.scale(zoom, zoom);
    new CanvasPainter(ctx, pictures, zoom).text(value, 0, size * 1.15, face, size, fill);
    // Cut to the real width, which only the browser knows.
    const real = Math.min(w, Math.max(1, ctx.measureText(value).width));
    const cut = newCanvas(real * zoom, h * zoom);
    cut.ctx.drawImage(canvas, 0, 0);
    return { png: new Uint8Array(await (await toBytes(cut.canvas, 'image/png')).arrayBuffer()), w: real, h, base: size * 1.15 };
  }
});

async function fontCss(): Promise<string> {
  const faces = [[config.fonts.display, 400, 'special-gothic-expanded'], [config.fonts.body, 400, 'special-gothic-400'], [config.fonts.body, 600, 'special-gothic-600']] as const;
  const rules = await Promise.all(
    faces.map(async ([family, weight, file]) => {
      const url = await dataUrl(await (await fetch(`/fonts/${file}.woff2`)).blob());
      return `@font-face{font-family:'${family}';font-weight:${weight};src:url(${url.replace(/^data:[^;]*/, 'data:font/woff2')}) format('woff2')}`;
    })
  );
  return rules.join('');
}

export function download({ blob, name }: { blob: Blob; name: string }) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Prints the pages themselves, not the screen around them. */
export async function printPages(wish: ExportWish) {
  await loadFonts();
  const pages = pagesFor({ ...wish, format: 'pdf' });
  const holder = document.createElement('div');
  holder.className = 'print-pages';
  holder.innerHTML = pages
    .map((page, i) => {
      const painter = new SvgPainter({ base: wish.photoBase, prefix: `print${i}-` });
      drawPage(painter, page);
      return painter.file(page.w, page.h, page.title);
    })
    .join('');
  const style = document.createElement('style');
  style.textContent = '@media print{@page{size:landscape;margin:8mm}body>*:not(.print-pages){display:none!important}}';
  document.body.appendChild(holder);
  document.body.appendChild(style);
  await Promise.all([...new Set([...holder.querySelectorAll('image')].map((item) => item.getAttribute('href') ?? ''))].map((src) => {
    const image = new Image();
    image.src = src;
    return image.decode().catch(() => undefined);
  }));
  const clear = () => {
    holder.remove();
    style.remove();
  };
  window.addEventListener('afterprint', clear, { once: true });
  window.print();
}
