import { Link, createFileRoute, notFound } from '@tanstack/react-router';
import { PlanPicture } from '~/app/PlanPicture';
import { SiteFooter, SiteHeader } from '~/components/Site';
import { config } from '~/lanyard.config';
import { siteUrl } from '~/lib/site';
import { templates } from '~/org/templates';
import { plural } from '~/org/text';
import { seo } from '~/utils/seo';

const description = '5 free org chart templates: small company, departments, regions, matrix, and nonprofit with a board. Fill them in online and export to PowerPoint, PDF, or PNG.';

export const Route = createFileRoute('/templates/')({
  beforeLoad: () => {
    if (!config.parts.templates) throw notFound();
  },
  head: () =>
    seo({
      title: `Org chart templates - ${config.name}`,
      description,
      path: '/templates',
      jsonLd: { '@context': 'https://schema.org', '@type': 'ItemList', name: 'Org chart templates', itemListElement: templates.map((item, i) => ({ '@type': 'ListItem', position: i + 1, name: item.title, url: siteUrl(`/templates/${item.slug}`) })) }
    }),
  component: Templates
});

const floor = ['bg-yellow', 'bg-white', 'bg-fog', 'bg-white', 'bg-yellow'];

function Templates() {
  return (
    <div>
      <SiteHeader />
      <main className='border-t-2 border-navy'>
        <div className='px-4 py-12 sm:px-6 lg:py-16'>
          <h1 className='display-1'>Org chart templates</h1>
          <p className='mt-4 max-w-2xl text-xl'>5 empty ships. Pick the shape closest to yours, click an open job, and write a name. No account, and it exports to PowerPoint, PDF, PNG, and SVG.</p>
        </div>
        {templates.map((item, i) => (
          <Link key={item.slug} to='/templates/$slug' params={{ slug: item.slug }} className={`group grid items-center gap-x-10 gap-y-6 border-t-2 border-navy px-4 py-8 sm:px-6 lg:grid-cols-[1fr_1.7fr] ${floor[i % floor.length]}`}>
            <div>
              <h2 className='display-2 decoration-[3px] underline-offset-8 group-hover:underline'>{item.name}</h2>
              <p className='mt-3 max-w-md text-lg'>{item.lead}</p>
              <p className='mt-3 text-[15px]'>{plural(Object.keys(item.chart.job).length, 'place')} in {plural(Object.keys(item.chart.team).length, 'team')}</p>
            </div>
            <PlanPicture chart={item.chart} ratio={2.1} width={1000} label={`Plan of the template: ${item.name}`} />
          </Link>
        ))}
      </main>
      <SiteFooter />
    </div>
  );
}
