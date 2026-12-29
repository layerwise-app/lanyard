import { useMemo, useState } from 'react';
import { Button } from '~/components/ui/button';
import { Dialog } from '~/components/ui/dialog';
import { Field, Select } from '~/components/ui/field';
import { SvgPainter } from '~/draw/svg';
import { type ExportWish, type Format, download, makeFile, pagesFor, printPages } from '~/export';
import { drawPage } from '~/export/pages';
import { track } from '~/lib/analytics';
import { sayDay, today } from '~/org/dates';
import { plural } from '~/org/text';
import { type Chart, companyOf } from '~/org/types';
import { Options, Problem, teamOptions, useWork } from './bits';
import { useSpace } from './workspace';

const formats: [Format, string, string][] = [
  ['pptx', 'PowerPoint', 'Every box and name can be edited.'],
  ['pdf', 'PDF', 'Real text, ready to print.'],
  ['png', 'PNG', 'A sharp picture for a page or a chat.'],
  ['svg', 'SVG', 'For design tools. Fonts are inside.'],
  ['csv', 'CSV', 'The list behind the chart, for spreadsheets.']
];

export default function ExportDialog({ chart, mode: first, teamId: team, day, sheetName, onClose }: { chart: Chart; mode: 'plan' | 'tree'; teamId: string; day: string; sheetName: string; onClose: () => void }) {
  const space = useSpace();
  const work = useWork();
  const [format, setFormat] = useState<Format>('pptx');
  const [mode, setMode] = useState(first);
  const [teamId, setTeam] = useState(team);
  const [several, setSeveral] = useState(false);
  const [done, setDone] = useState('');
  const company = companyOf(chart).name;
  const wish: ExportWish = {
    chart, format, mode, teamId, several, photoBase: space.photoBase,
    name: teamId ? `${company} ${chart.team[teamId]?.name}` : company,
    note: `${sayDay(day || today())}${sheetName ? `. What-if sheet “${sheetName}”, not the real chart` : ''}`
  };
  const pages = useMemo(() => pagesFor(wish), [chart, format, mode, teamId, several]);
  const preview = useMemo(() => {
    const page = pages[0];
    if (!page) return '';
    const painter = new SvgPainter({ base: space.photoBase, prefix: 'ex' });
    drawPage(painter, page);
    return painter.body();
  }, [pages, space.photoBase]);
  const picture = format !== 'csv';
  const choice = 'flex min-h-11 items-center gap-2.5 font-semibold';
  return (
    <Dialog open onClose={onClose} title='Export' wide>
      <form
        className='grid gap-6 md:grid-cols-[1fr_1.25fr]'
        onSubmit={(event) => {
          event.preventDefault();
          setDone('');
          void work.run(async () => {
            const file = await makeFile(wish);
            download(file);
            track('chart_exported', { format, view: mode });
            setDone(file.name);
          });
        }}
      >
        <div className='flex flex-col gap-5'>
          <fieldset>
            <legend className='mb-1 text-sm font-semibold'>Format</legend>
            {formats.map(([value, label, about]) => (
              <label key={value} className='flex min-h-11 items-center gap-3 border-b border-line py-1'>
                <input type='radio' name='format' className='size-5 shrink-0 accent-navy' checked={format === value} onChange={() => { setFormat(value); setDone(''); }} />
                <span className='text-[15px] leading-snug'><strong className='font-semibold'>{label}.</strong> {about}</span>
              </label>
            ))}
          </fieldset>
          {picture ? (
            <fieldset className='flex gap-6'>
              <legend className='mb-1 text-sm font-semibold'>Drawing</legend>
              {(['plan', 'tree'] as const).map((value) => <label key={value} className={choice}><input type='radio' name='mode' className='size-5 accent-navy' checked={mode === value} onChange={() => setMode(value)} />{value === 'plan' ? 'Deck plan' : 'Tree'}</label>)}
            </fieldset>
          ) : null}
          <Field label='Who is in it'>{(p) => <Select {...p} value={teamId} onChange={(event) => setTeam(event.target.value)}><option value=''>The whole company</option><Options items={teamOptions(chart)} /></Select>}</Field>
          {picture ? (
            <fieldset className='flex gap-6'>
              <legend className='mb-1 text-sm font-semibold'>Pages</legend>
              <label className={choice}><input type='radio' name='pages' className='size-5 accent-navy' checked={!several} onChange={() => setSeveral(false)} />1</label>
              <label className={choice}><input type='radio' name='pages' className='size-5 accent-navy' checked={several} onChange={() => setSeveral(true)} />1 for each part</label>
            </fieldset>
          ) : null}
        </div>
        <div className='flex min-w-0 flex-col gap-3'>
          {picture && pages[0] ? (
            <>
              <svg viewBox={`0 0 ${pages[0].w} ${pages[0].h}`} role='img' aria-label='The first page' className='h-auto w-full border-2 border-navy' dangerouslySetInnerHTML={{ __html: preview }} />
              <p className='text-[15px] text-slate'>
                {plural(pages.length, format === 'pptx' ? 'slide' : 'page')}.{' '}
                {pages.length > 1 ? `The whole first, then ${pages.slice(1, 4).map((page) => page.title).join(', ')}${pages.length > 4 ? ', and so on' : ''}.` : Object.keys(chart.person).length > 50 && !teamId ? 'With this many people, choose 1 page for each part to read every name on paper.' : ''}
              </p>
            </>
          ) : (
            <p className='bg-fog p-4 text-[15px]'>1 row per person and open job, with team, boss, and every field you may see. Lanyard can read the same file again. Cells that look like formulas are made harmless.</p>
          )}
          <Problem>{work.error}</Problem>
          <div className='mt-auto flex flex-wrap items-center gap-3 pt-2'>
            <Button type='submit' disabled={work.busy}>{work.busy ? 'Making the file…' : 'Export'}</Button>
            {picture ? <Button look='line' disabled={work.busy} onClick={() => work.run(() => printPages(wish))}>Print</Button> : null}
            <span role='status' className='text-[15px]'>{done ? `Saved as ${done}` : ''}</span>
          </div>
        </div>
      </form>
    </Dialog>
  );
}
