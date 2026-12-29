import { Link, createFileRoute, notFound, useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import { PlanPicture } from '~/app/PlanPicture';
import { Problem, useWork } from '~/app/bits';
import { localStore } from '~/app/local';
import { SiteFooter, SiteHeader } from '~/components/Site';
import { Button } from '~/components/ui/button';
import { Dialog } from '~/components/ui/dialog';
import { config } from '~/lanyard.config';
import { templates } from '~/org/templates';
import { seo } from '~/utils/seo';

const find = (slug: string) => (config.parts.templates ? templates.find((item) => item.slug === slug) : undefined);

export const Route = createFileRoute('/templates/$slug')({
  beforeLoad: ({ params }) => {
    if (!find(params.slug)) throw notFound();
  },
  head: ({ params }) => {
    const item = find(params.slug);
    return item ? seo({ title: item.title, description: item.description, path: `/templates/${item.slug}` }) : {};
  },
  component: TemplatePage
});

function TemplatePage() {
  const item = find(Route.useParams().slug)!;
  const navigate = useNavigate();
  const work = useWork();
  const [replace, setReplace] = useState('');
  const start = (sure: boolean) =>
    work.run(async () => {
      const store = localStore('mine');
      await store.load();
      if (!sure && store.get().status === 'ready') return setReplace(store.name);
      await store.start(item.chart, `Started from the template ${item.name}`);
      await navigate({ to: '/chart/$', params: { _splat: '' } });
    });
  const save = (format: 'pptx' | 'pdf') =>
    work.run(async () => {
      const { makeFile, download } = await import('~/export');
      download(await makeFile({ chart: item.chart, format, mode: 'tree', teamId: '', several: false, note: '', name: item.title, photoBase: '' }));
    });
  return (
    <div>
      <SiteHeader />
      <main className='border-t-2 border-navy'>
        <div className='grid items-end gap-x-10 gap-y-6 px-4 py-10 sm:px-6 lg:grid-cols-[1.4fr_1fr]'>
          <div>
            <p className='mb-3'><Link to='/templates' className='font-semibold underline underline-offset-4'>All templates</Link></p>
            <h1 className='display-1'>{item.title}</h1>
          </div>
          <div className='flex flex-col items-start gap-4'>
            <p className='text-lg'>{item.lead}</p>
            <div className='flex flex-wrap gap-3'>
              <Button look='red' disabled={work.busy} onClick={() => start(false)}>Fill it in</Button>
              <Button look='line' disabled={work.busy} onClick={() => save('pptx')}>Empty PowerPoint</Button>
              <Button look='line' disabled={work.busy} onClick={() => save('pdf')}>Empty PDF</Button>
            </div>
            <Problem>{work.error}</Problem>
          </div>
        </div>
        <div className='border-y-2 border-navy bg-fog'>
          <PlanPicture chart={item.chart} ratio={1.9} width={1680} label={`Plan of the ${item.title}`} className='max-sm:hidden' />
          <PlanPicture chart={item.chart} ratio={0.78} width={480} label={`Plan of the ${item.title}`} className='sm:hidden' />
        </div>
        <div className='grid gap-10 px-4 py-14 sm:px-6 lg:grid-cols-3'>
          <section><h2 className='display-3 mb-3'>It fits when</h2><ul>{item.good.map((line) => <li key={line} className='border-t border-line py-2.5 text-lg last:border-b'>{line}</li>)}</ul></section>
          <section><h2 className='display-3 mb-3'>A tip</h2><p className='text-lg text-pretty'>{item.tip}</p></section>
          <section><h2 className='display-3 mb-3'>The other shapes</h2><ul>{templates.filter((other) => other !== item).map((other) => <li key={other.slug} className='border-t border-line last:border-b'><Link to='/templates/$slug' params={{ slug: other.slug }} className='block py-2.5 text-lg font-semibold hover:bg-yellow'>{other.title}</Link></li>)}</ul></section>
        </div>
      </main>
      <SiteFooter />
      <Dialog open={Boolean(replace)} onClose={() => setReplace('')} title='Replace your chart?' about={`This browser already holds ${replace}. It keeps 1 chart at a time without an account. Export it or save it online first if you need it.`}>
        <div className='flex flex-wrap gap-3'>
          <Button look='red' disabled={work.busy} onClick={() => start(true)}>Replace it</Button>
          <Button asChild look='line'><Link to='/chart/$' params={{ _splat: '' }}>Open {replace}</Link></Button>
        </div>
      </Dialog>
    </div>
  );
}
