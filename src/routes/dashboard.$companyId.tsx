import { Outlet, createFileRoute, notFound, redirect } from '@tanstack/react-router';
import { OnlineWorkspace } from '~/app/workspace';
import { NotFound } from '~/components/NotFound';
import { config } from '~/lanyard.config';
import { getAuthSession } from '~/lib/auth.functions';
import { OrgError, companyOf } from '~/org/types';
import { call } from '~/server/rpc';
import { seo } from '~/utils/seo';

export const Route = createFileRoute('/dashboard/$companyId')({
  beforeLoad: async ({ location }) => {
    if (!(await getAuthSession())) throw redirect({ to: '/sign-in', search: { next: location.href } });
  },
  loader: async ({ params }) => {
    try {
      return await call('getCompany', { companyId: params.companyId });
    } catch (error) {
      if (error instanceof OrgError && error.code === 'no-access') throw notFound();
      throw error;
    }
  },
  notFoundComponent: () => <NotFound title='This company isn’t here.' about='It may have been deleted, or you may be signed in with another account.' />,
  // Always fresh: other people change this chart too.
  gcTime: 0,
  head: ({ loaderData }) => seo({ title: `${loaderData ? companyOf(loaderData.chart).name : 'Company'} - ${config.name}`, noindex: true }),
  component: Company
});

function Company() {
  const { companyId } = Route.useParams();
  return (
    <OnlineWorkspace key={companyId} companyId={companyId} first={Route.useLoaderData()}>
      <Outlet />
    </OnlineWorkspace>
  );
}
