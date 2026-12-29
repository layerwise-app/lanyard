import { Link, createFileRoute, useNavigate } from '@tanstack/react-router';
import { useMemo, useState } from 'react';
import { ChartView } from '~/app/ChartView';
import { waiting } from '~/app/Import';
import { Later } from '~/app/Later';
import { PlanPicture } from '~/app/PlanPicture';
import { DifferenceList } from '~/app/panels';
import { LocalWorkspace } from '~/app/workspace';
import { Face } from '~/components/Face';
import { SiteFooter, SiteHeader } from '~/components/Site';
import { Button } from '~/components/ui/button';
import { Textarea } from '~/components/ui/field';
import { SvgPainter } from '~/draw/svg';
import { drawPage, makePages } from '~/export/pages';
import { config } from '~/lanyard.config';
import { site, siteUrl } from '~/lib/site';
import { chain } from '~/org/chain';
import { sayDay, today } from '~/org/dates';
import { guessColumns } from '~/org/import/columns';
import { planImport } from '~/org/import/plan';
import { readCells } from '~/org/import/table';
import { indexOf } from '~/org/query';
import { laySheet } from '~/org/sheet';
import { type Chart, emptyChart, fieldKeys, fieldNames } from '~/org/types';
import { sample } from '~/sample';
import { seo } from '~/utils/seo';

const description = 'Paste a list from a spreadsheet and get an org chart in a minute. Every team is a room, and everyone in it says what to ask them about. No account needed.';

export const Route = createFileRoute('/')({
  // The day is chosen on the server, so both sides draw the same picture.
  loader: () => ({ day: today('America/Los_Angeles') }),
  staleTime: Infinity,
  head: () =>
    seo({
      title: `${config.name}: org chart and people directory`,
      description,
      path: '/',
      jsonLd: { '@context': 'https://schema.org', '@type': 'WebApplication', name: site.name, url: siteUrl('/'), description, applicationCategory: 'BusinessApplication', operatingSystem: 'Any', browserRequirements: 'Requires JavaScript', isAccessibleForFree: true }
    }),
  component: Home
});

function Home() {
  const { day } = Route.useLoaderData();
  const { chart } = useMemo(() => sample(day), [day]);
  return (
    <div>
      <a href='#main' className='sr-only z-50 bg-yellow p-3 font-semibold focus:not-sr-only focus:absolute'>Skip to the page</a>
      <SiteHeader />
      <main id='main'>
        <section className='flex flex-col lg:min-h-[calc(100svh-4rem)]'>
          <div className='grid items-end gap-x-10 gap-y-3 px-4 pt-1 pb-4 sm:px-6 sm:pb-6 lg:grid-cols-[1.5fr_1fr]'>
            <h1 className='display-1'>Stop asking Priya who does what.</h1>
            <div className='flex flex-col items-start gap-4'>
              <p className='max-w-xl text-base text-pretty sm:text-lg max-sm:sr-only'>Lanyard draws your company like a deck plan. Teams are rooms, and everyone in them says what to ask them about.</p>
              <div className='flex flex-wrap gap-3 max-sm:hidden'>
                <Button asChild look='red'><Link to='/chart/$' params={{ _splat: 'import' }}>Paste your own list</Link></Button>
                <Button asChild look='line'><Link to='/sample/$' params={{ _splat: '' }}>Open the sample full size</Link></Button>
              </div>
            </div>
          </div>
          <div className='flex h-[calc(100svh-11.5rem)] min-h-[27rem] flex-col lg:h-auto lg:min-h-[34rem] lg:flex-1'>
            <LocalWorkspace which='sample' base='/sample'>
              <ChartView embedded examples={['a refund', 'broken radar', 'the winter schedule', 'a wedding on a boat']}>
                <div className='absolute inset-0 grid place-items-center overflow-hidden'>
                  <PlanPicture chart={chart} ratio={2.1} width={1440} label='The deck plan of Tolliver Ferries' className='max-h-full max-sm:hidden' />
                  <PlanPicture chart={chart} ratio={0.78} width={390} label='The deck plan of Tolliver Ferries' className='max-h-full sm:hidden' />
                </div>
              </ChartView>
            </LocalWorkspace>
          </div>
          <p className='border-b-2 border-navy px-4 py-3 text-[15px] sm:px-6'>Tolliver Ferries is a made-up company, and this copy is yours. Drag somebody into another room: it only happens on a what-if sheet, in this browser.</p>
        </section>
        <PasteDemo />
        {config.parts.chain ? <ChainDemo chart={chart} /> : null}
        {config.parts.sheets ? <SheetDemo chart={chart} /> : null}
        <PersonDemo chart={chart} />
        <PaperDemo chart={chart} day={day} />
        <Privacy />
      </main>
      <SiteFooter />
    </div>
  );
}

const list = `Name\tJob title\tTeam\tReports to
Imogen Vasquez-Reid\tFounder\tOffice\t
Teo Marchetti\tHead Baker\tBakehouse\tImogen Vasquez-Reid
Aiko Brandt\tBaker\tBakehouse\tTeo Marchetti
Sam Oduya\tBaker\tBakehouse\tTeo Marchetti
Open\tNight Baker\tBakehouse\tTeo Marchetti
Lena Fairweather\tShop Lead\tShop\tImogen Vasquez-Reid
Joss Whelan\tShop Assistant\tShop\tLena Fairweather
Mina Castell\tShop Assistant\tShop\tLena Fairweather
Rui Pestana\tDriver\tDeliveries\tImogen Vasquez-Reid`;

function PasteDemo() {
  const navigate = useNavigate();
  const [text, setText] = useState(list);
  const result = useMemo(() => {
    const rows = readCells(text);
    if (!rows.length || rows.length > 200) return null;
    return planImport(emptyChart('Your company'), { rows, ...guessColumns(rows), fixes: {}, removeMissing: false });
  }, [text]);
  return (
    <section className='bg-yellow px-4 py-16 sm:px-6 lg:py-24'>
      <h2 className='display-1 max-w-[16ch]'>A list goes in. A chart comes out.</h2>
      <div className='mt-10 grid items-stretch gap-6 lg:grid-cols-2'>
        <form className='flex flex-col gap-3' onSubmit={(event) => {
          event.preventDefault();
          waiting.text = text;
          void navigate({ to: '/chart/$', params: { _splat: 'import' } });
        }}>
          <label htmlFor='demo-list' className='text-lg'>Paste cells from your spreadsheet here, or change this list and watch.</label>
          <Textarea id='demo-list' wrap='off' spellCheck={false} value={text} onChange={(event) => setText(event.target.value)} className='min-h-72 flex-1 font-mono text-[13px] whitespace-pre [tab-size:22]' />
          <Button type='submit' className='self-start' disabled={!text.trim()}>Go on with this list</Button>
        </form>
        <div className='flex flex-col gap-3'>
          {result ? <PlanPicture chart={result.chart} ratio={1.35} width={900} label='The chart this list makes' className='border-2 border-navy bg-white' /> : <div className='grid flex-1 place-items-center border-2 border-navy bg-white p-6 text-lg'>Your chart shows up here.</div>}
          <p className='text-[15px]' role='status'>
            {result?.problems.find((problem) => problem.kind === 'stop')?.say ?? 'Lanyard finds bosses by name, email, or employee ID, and asks before it saves when something doesn’t add up.'}
          </p>
        </div>
      </div>
    </section>
  );
}

function ChainDemo({ chart }: { chart: Chart }) {
  const from = 'milo';
  const to = 'tilda';
  const steps = chain(chart, from, to) ?? [];
  const { nameOf, titleOf } = indexOf(chart);
  const way = [from, ...steps.map((step) => step.to)];
  return (
    <section className='on-dark bg-navy text-white'>
      <div className='grid gap-x-10 gap-y-8 px-4 py-16 sm:px-6 lg:grid-cols-[1fr_1.6fr] lg:items-center lg:py-24'>
        <div>
          <h2 className='display-2'>What does {nameOf(from)} have to do with {nameOf(to)}?</h2>
          <ol className='mt-8 flex flex-col'>
            {way.map((id, i) => (
              <li key={id}>
                {i ? <p className='ml-7 border-l-4 border-yellow py-2 pl-5 text-[15px]'>{steps[i - 1]!.say}</p> : null}
                <div className='flex items-center gap-4'>
                  <Face person={chart.person[id]!} className='size-14' />
                  <p><strong className='font-display font-normal'>{nameOf(id)}</strong><span className='block text-[15px] text-white/85'>{titleOf(id)}</span></p>
                </div>
              </li>
            ))}
          </ol>
          <Button asChild look='yellow' className='mt-8'><Link to='/sample/$' params={{ _splat: '' }} search={{ from, to }}>Try 2 other people</Link></Button>
        </div>
        <Later ratio={1.7}>{() => <PlanPicture chart={chart} ratio={1.7} width={1100} way={way} label={`The way from ${nameOf(from)} to ${nameOf(to)} on the plan`} />}</Later>
      </div>
    </section>
  );
}

function SheetDemo({ chart }: { chart: Chart }) {
  const after = useMemo(() => laySheet(chart, [{ id: 'demo', op: { op: 'moveTeam', id: 'parts', parentId: 'office' } }, { id: 'demo2', op: { op: 'movePerson', id: 'kelsey', teamId: 'desk', bossId: 'naomi' } }]).chart, [chart]);
  return (
    <section className='grid bg-white lg:grid-cols-[1.6fr_1fr]'>
      <Later ratio={1.35} className='bg-fog'>{() => <PlanPicture chart={after} before={chart} ratio={1.35} width={1100} label='The plan with 2 what-if moves on it' />}</Later>
      <div className='on-dark flex flex-col bg-red px-4 py-14 text-white sm:px-8'>
        <h2 className='display-2'>Try it on a sheet first.</h2>
        <p className='mt-4 text-lg'>A what-if sheet lies over the plan. Move a person or a whole team, see what follows, and show it to the people you choose. Nothing is real until you say so.</p>
        <div className='mt-8 border-2 border-navy bg-white text-navy'><DifferenceList before={chart} after={after} /></div>
      </div>
    </section>
  );
}

function PersonDemo({ chart }: { chart: Chart }) {
  const person = chart.person.keiko ?? Object.values(chart.person).find((item) => item.photo && item.job)!;
  const { titleOf, teamOf } = indexOf(chart);
  return (
    <section className='grid border-t-2 border-navy sm:grid-cols-2'>
      <Face person={person} pixels={640} className='w-full' alt={person.photo ? person.photoAlt || `Portrait of ${person.name}` : ''} />
      <div className='flex flex-col justify-center gap-6 px-4 py-14 sm:px-8 lg:px-14'>
        <h2 className='display-2'>“{person.job}”</h2>
        <p className='text-lg'><strong className='font-semibold'>{person.name}</strong>, {titleOf(person.id)}, {teamOf(person.id)?.name}</p>
        <div><p className='mb-1 text-[15px] text-slate'>Ask me about</p><ul>{person.ask.map((phrase) => <li key={phrase} className='border-t border-line py-2 text-lg last:border-b'>{phrase}</li>)}</ul></div>
        <p className='max-w-md text-[17px]'>Everyone writes their own page. That’s what “Who do I ask” searches: plain rules over people’s own words, not AI.</p>
        <Button asChild look='line' className='self-start'><Link to='/sample/$' params={{ _splat: 'people' }}>Meet the other 117</Link></Button>
      </div>
    </section>
  );
}

function PaperDemo({ chart, day }: { chart: Chart; day: string }) {
  const page = useMemo(() => makePages({ chart, mode: 'tree', teamId: 'yard', several: false, aspect: 16 / 9, note: sayDay(day) })[0]!, [chart, day]);
  const html = useMemo(() => {
    const painter = new SvgPainter({ prefix: 'paper' });
    drawPage(painter, page);
    return painter.body();
  }, [page]);
  return (
    <section className='border-t-2 border-navy bg-fog px-4 py-16 sm:px-6 lg:py-24'>
      <div className='grid gap-10 lg:grid-cols-[1fr_1.7fr] lg:items-center'>
        <div>
          <h2 className='display-2'>The board still wants a slide.</h2>
          <p className='mt-4 max-w-lg text-lg'>Export the plan or a classic tree as PowerPoint with boxes you can edit, PDF, PNG, or SVG. Take 1 team or the whole company, on 1 page or split so that every name can be read.</p>
        </div>
        <svg viewBox={`0 0 ${page.w} ${page.h}`} role='img' aria-label='A slide with the tree of the Repair Yard' className='h-auto w-full border-2 border-navy bg-white' dangerouslySetInnerHTML={{ __html: html }} />
      </div>
    </section>
  );
}

function Privacy() {
  const says = { everyone: 'Everyone', managers: 'Their managers', admins: 'Admins' };
  return (
    <section className='grid gap-x-10 gap-y-8 border-t-2 border-navy px-4 py-16 sm:px-6 lg:grid-cols-[1fr_1.7fr] lg:py-24'>
      <div>
        <h2 className='display-2'>Not everyone needs a birthday.</h2>
        <p className='mt-4 max-w-lg text-lg'>An admin decides who sees each field. The server leaves the rest out of the page, the search, and every export. This is how a new company starts.</p>
        <Button asChild look='red' className='mt-8'><Link to='/chart/$' params={{ _splat: 'import' }}>Paste your own list</Link></Button>
      </div>
      <table className='h-fit w-full text-left text-[17px]'>
        <thead><tr className='border-b-2 border-navy'><th className='py-2 font-semibold'>On somebody’s page</th><th className='py-2 font-semibold'>Who sees it</th></tr></thead>
        <tbody>{fieldKeys.map((field) => <tr key={field} className='border-b border-line'><td className='py-2 pr-4'>{fieldNames[field]}</td><td className='py-2'><span className={config.levels[field] === 'everyone' ? '' : config.levels[field] === 'managers' ? 'bg-yellow px-2 font-semibold' : 'bg-red px-2 font-semibold text-white'}>{says[config.levels[field]]}</span></td></tr>)}</tbody>
      </table>
    </section>
  );
}
