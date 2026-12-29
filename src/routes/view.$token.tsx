import { Outlet, createFileRoute } from '@tanstack/react-router';
import { OutsideWorkspace } from '~/app/workspace';
import { SiteFooter, SiteHeader } from '~/components/Site';
import { companyOf } from '~/org/types';
import { call } from '~/server/rpc';
import { seo } from '~/utils/seo';

const closed = { 'x-robots-tag': 'noindex, nofollow, noarchive', 'referrer-policy': 'no-referrer', 'cache-control': 'private, no-store' };

export const Route = createFileRoute('/view/$token')({
  loader: ({ params }) => call('outside', { token: params.token }),
  gcTime: 0,
  headers: () => closed,
  head: ({ loaderData }) => seo({ title: loaderData ? companyOf(loaderData.chart).name : 'This link is off', noindex: true }),
  component: Outside
});

function Outside() {
  const data = Route.useLoaderData();
  const { token } = Route.useParams();
  if (!data)
    return (
      <div className='flex min-h-dvh flex-col'>
        <SiteHeader />
        <main className='flex flex-1 flex-col items-start justify-center gap-5 bg-yellow px-4 py-20 sm:px-10'>
          <h1 className='display-1 max-w-[12ch]'>This link is turned off.</h1>
          <p className='max-w-lg text-xl'>Ask the person who sent it to you for a new one.</p>
        </main>
        <SiteFooter />
      </div>
    );
  return (
    <OutsideWorkspace chart={data.chart} base={`/view/${token}`}>
      <Outlet />
    </OutsideWorkspace>
  );
}
