import { useNavigate } from '@tanstack/react-router';
import { useMemo, useRef, useState } from 'react';
import { Button } from '~/components/ui/button';
import { Input, Note, Select, Textarea } from '~/components/ui/field';
import { config } from '~/lanyard.config';
import { type ColumnKey, type Mapping, columnKeys, columnNames, guessColumns } from '~/org/import/columns';
import { type Problem as Trouble, planImport } from '~/org/import/plan';
import { readCells } from '~/org/import/table';
import { plural } from '~/org/text';
import { Page, Problem, useWork } from './bits';
import { PlanPicture } from './PlanPicture';
import { useSpace } from './workspace';

const example = `Name\tJob title\tTeam\tReports to
Marguerite Oyelaran\tOwner\tFront Office\t
Dov Lindqvist\tShop Manager\tShop Floor\tMarguerite Oyelaran
Pilar Banerjee\tMechanic\tShop Floor\tDov Lindqvist
Open\tMechanic\tShop Floor\tDov Lindqvist`;

/** Text pasted on the landing page, waiting for this page to open. */
export const waiting = { text: '' };

export function Import() {
  const space = useSpace();
  const navigate = useNavigate();
  const work = useWork();
  const [rows, setRows] = useState<string[][] | null>(() => (waiting.text ? readCells(waiting.text) : null));
  const [text, setText] = useState('');
  const [guess, setGuess] = useState(() => (rows ? guessColumns(rows) : null));
  const [mapping, setMapping] = useState<Mapping>(guess?.mapping ?? []);
  const [hasHead, setHasHead] = useState(guess?.hasHead ?? true);
  const [fixes, setFixes] = useState<Record<string, string>>({});
  const [removeMissing, setRemove] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  waiting.text = '';

  const take = (next: string[][]) => {
    if (!next.length) throw new Error('There is nothing in this list. Copy the cells with their headings and paste them here.');
    if (next.length > config.limits.people + 1) throw new Error(`This list has ${next.length.toLocaleString('en-US')} rows. A chart holds up to ${config.limits.people.toLocaleString('en-US')} people.`);
    const found = guessColumns(next);
    setGuess(found);
    setMapping(found.mapping);
    setHasHead(found.hasHead);
    setFixes({});
    setRemove(false);
    setRows(next);
    window.scrollTo({ top: 0 });
  };
  const open = (chosen: File | undefined) =>
    work.run(async () => {
      if (!chosen) return;
      if (chosen.size > config.limits.importBytes) throw new Error('This file is over 5 MB. Save only the sheet with your people, and try again.');
      if (/\.xlsx$/i.test(chosen.name)) {
        const { readXlsx } = await import('~/org/import/xlsx');
        return take(readXlsx(new Uint8Array(await chosen.arrayBuffer())));
      }
      if (/\.(csv|tsv|txt)$/i.test(chosen.name)) return take(readCells(await chosen.text()));
      throw new Error('Choose a CSV or XLSX file. In older Excel files, use “Save as” first.');
    });

  const input = useMemo(() => (rows ? { rows, mapping, hasHead, fixes, removeMissing } : null), [rows, mapping, hasHead, fixes, removeMissing]);
  const plan = useMemo(() => (input ? planImport(space.chart, input) : null), [input, space.chart]);

  if (!rows || !plan || !input)
    return (
      <Page title='Paste a list' about='Copy the cells from your spreadsheet, with their headings, and paste them here. Nothing is saved until you have seen the result.'>
        <form
          className='flex flex-col gap-4'
          onSubmit={(event) => {
            event.preventDefault();
            void work.run(() => take(readCells(text)));
          }}
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => {
            event.preventDefault();
            void open(event.dataTransfer.files[0]);
          }}
        >
          <Textarea aria-label='Your list' className='min-h-72 font-mono text-sm whitespace-pre' wrap='off' spellCheck={false} placeholder={example} value={text} onChange={(event) => setText(event.target.value)}
            onPaste={(event) => {
              const pasted = event.clipboardData.getData('text');
              if (!text && pasted.includes('\n')) {
                event.preventDefault();
                void work.run(() => take(readCells(pasted)));
              }
            }} />
          <Problem>{work.error}</Problem>
          <div className='flex flex-wrap items-center gap-3'>
            <Button type='submit' disabled={!text.trim() || work.busy}>Read this list</Button>
            <Button look='line' disabled={work.busy} onClick={() => file.current?.click()}>Open a CSV or XLSX file</Button>
            <input ref={file} type='file' accept='.csv,.tsv,.txt,.xlsx' hidden onChange={(event) => { void open(event.target.files?.[0]); event.target.value = ''; }} />
            <Button look='plain' onClick={() => setText(example)}>Fill in an example</Button>
          </div>
          <p className='max-w-2xl text-slate'>Names are enough to start. With a “Reports to” column, by name, email, or employee ID, Lanyard draws the bosses too. Write “Open” as the name of a job nobody holds. Files can be up to 5 MB.</p>
        </form>
      </Page>
    );

  const stops = plan.problems.filter((problem) => problem.kind === 'stop');
  const notes = plan.problems.filter((problem) => problem.kind === 'note');
  const fix = (key: string, value: string) => setFixes({ ...fixes, [key]: value });
  const save = () =>
    work.run(async () => {
      await space.importList(input);
      await navigate({ to: space.base as '/' });
    });
  const { counted } = plan;
  const already = Object.keys(space.chart.person).length > 0;
  return (
    <Page wide title={stops.length ? `${plural(stops.length, 'thing')} to fix` : 'Ready to save'}
      about={`${plural(counted.rows, 'row')}: ${plural(counted.people, 'person', 'people')}, ${plural(counted.jobs, 'open job')}${counted.waiting ? `, and ${counted.waiting} waiting for a fix` : ''}. Nothing is saved yet.`}
      side={<div className='flex flex-wrap gap-3'><Button look='line' onClick={() => setRows(null)}>Start over</Button><Button look={stops.length ? 'navy' : 'red'} disabled={stops.length > 0 || work.busy} onClick={save}>{work.busy ? 'Saving…' : already ? 'Save these changes' : 'Make the chart'}</Button></div>}>
      <Problem>{work.error}</Problem>
      <div className='grid gap-10 lg:grid-cols-[1fr_1fr]'>
        <div className='flex min-w-0 flex-col gap-10'>
          {stops.length ? (
            <section aria-label='To fix'>
              <ul className='flex flex-col gap-3'>{stops.map((problem) => <Fix key={problem.id} problem={problem} onFix={fix} />)}</ul>
            </section>
          ) : null}
          {Object.keys(fixes).length ? (
            <section>
              <h2 className='display-3 mb-2'>Fixed here</h2>
              <ul>
                {Object.entries(fixes).map(([key, value]) => {
                  const [row, column] = key.split(':');
                  const [, target] = /^=row:(\d+)$/.exec(value) ?? [];
                  const at = mapping.findIndex((item) => item === 'name');
                  return (
                    <li key={key} className='flex justify-between gap-3 border-b border-line py-2'>
                      <span>Row {row}, {columnNames[column as ColumnKey].toLowerCase()}: {value === '=none' ? 'nobody' : target ? `${at > -1 ? rows[Number(target) - 1]?.[at] : ''} (row ${target})` : value.startsWith('=id:') ? space.chart.person[value.slice(4)]?.name : value || 'cleared'}</span>
                      <Button look='plain' onClick={() => { const { [key]: _, ...rest } = fixes; setFixes(rest); }}>Undo</Button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ) : null}
          <section>
            <h2 className='display-3 mb-1'>What each column holds</h2>
            <label className='mb-3 flex min-h-11 items-center gap-3'><input type='checkbox' className='size-5 accent-navy' checked={hasHead} onChange={(event) => { setHasHead(event.target.checked); setFixes({}); }} />The first row holds headings</label>
            <ul className='border-t-2 border-navy'>
              {mapping.map((key, i) => (
                <li key={i} className='grid grid-cols-2 items-center gap-4 border-b border-line py-2'>
                  <span className='min-w-0'>
                    <strong className='block truncate font-semibold'>{(hasHead && rows[0]?.[i]) || `Column ${i + 1}`}</strong>
                    <span className='block truncate text-sm text-slate'>{rows.slice(hasHead ? 1 : 0, 4).map((row) => row[i]).filter(Boolean).join(', ') || 'empty'}</span>
                  </span>
                  <Select aria-label={`What column ${i + 1} holds`} value={key} onChange={(event) => setMapping(mapping.map((item, j) => (j === i ? (event.target.value as ColumnKey) : item === event.target.value ? '' : item)))}>
                    <option value=''>Don’t import</option>
                    {columnKeys.map((item) => <option key={item} value={item}>{columnNames[item]}</option>)}
                  </Select>
                </li>
              ))}
            </ul>
          </section>
        </div>
        <div className='flex min-w-0 flex-col gap-8'>
          <PlanPicture chart={plan.chart} ratio={1.35} width={900} base={space.photoBase} label='How the chart will look' className='border-2 border-navy bg-fog' />
          {notes.length ? (
            <section>
              <h2 className='display-3 mb-2'>Good to know</h2>
              <ul className='flex flex-col gap-2 text-[15px]'>{notes.map((note) => <li key={note.id} className='border-l-4 border-yellow pl-3'>{note.say}</li>)}</ul>
            </section>
          ) : null}
          {already ? (
            <section className='flex flex-col gap-4'>
              <h2 className='display-3'>Compared with the chart now</h2>
              <Names title={`${plural(plan.added.length, 'person', 'people')} added`} names={plan.added} />
              <Names title={`${plural(plan.updated.length, 'person', 'people')} updated`} names={plan.updated.map((item) => `${item.name} (${item.fields.join(', ')})`)} />
              <p>{plural(plan.same, 'person stays', 'people stay')} the same.</p>
              {plan.missing.length ? (
                <Note tone='yellow'>
                  <Names title={`${plural(plan.missing.length, 'person isn’t', 'people aren’t')} in this list`} names={plan.missing.map((item) => item.name)} open />
                  <label className='mt-3 flex min-h-11 items-center gap-3 font-semibold'><input type='checkbox' className='size-5 accent-navy' checked={removeMissing} onChange={(event) => setRemove(event.target.checked)} />Remove them from the chart</label>
                  {!removeMissing ? <p className='text-sm'>They stay unless you check this.</p> : null}
                </Note>
              ) : null}
            </section>
          ) : null}
        </div>
      </div>
    </Page>
  );
}

function Names({ title, names, open }: { title: string; names: string[]; open?: boolean }) {
  if (!names.length) return <p>{title}.</p>;
  return (
    <details open={open}>
      <summary className='min-h-9 font-semibold'>{title}</summary>
      <ul className='scroll-quiet mt-1 max-h-60 overflow-y-auto pl-4 text-[15px]'>{names.map((name, i) => <li key={i}>{name}</li>)}</ul>
    </details>
  );
}

function Fix({ problem, onFix }: { problem: Trouble; onFix: (key: string, value: string) => void }) {
  const [value, setValue] = useState('');
  const { fix } = problem;
  return (
    <li className='bg-yellow p-4'>
      <p className='mb-3 text-[17px] leading-snug font-semibold'>{problem.say}</p>
      {fix ? (
        fix.choices.length ? (
          <Select aria-label={`Fix for row ${fix.row}`} value='' onChange={(event) => event.target.value && onFix(`${fix.row}:${fix.column}`, event.target.value)}>
            <option value=''>Choose a person</option>
            {fix.choices.map((choice) => <option key={choice.value} value={choice.value}>{choice.label}</option>)}
          </Select>
        ) : (
          <form className='flex flex-wrap gap-2' onSubmit={(event) => { event.preventDefault(); onFix(`${fix.row}:${fix.column}`, value); }}>
            <Input aria-label={`${columnNames[fix.column]} for row ${fix.row}`} placeholder={columnNames[fix.column]} value={value} onChange={(event) => setValue(event.target.value)} className='flex-1 basis-40' />
            <Button type='submit' disabled={fix.column === 'name' && !value.trim()}>{value.trim() || fix.column === 'name' ? 'Use this' : 'Clear it'}</Button>
          </form>
        )
      ) : null}
    </li>
  );
}
