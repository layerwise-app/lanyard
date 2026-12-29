import { Link, createFileRoute, redirect, useNavigate, useRouter } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { ConfirmEmail } from '~/app/Shell';
import { Page, Problem, useWork } from '~/app/bits';
import { saveOnline, unsavedChart } from '~/app/keep';
import type { LocalStore } from '~/app/local';
import { SiteFooter, SiteHeader } from '~/components/Site';
import { Button } from '~/components/ui/button';
import { config } from '~/lanyard.config';
import { signOut } from '~/lib/auth-client';
import { getAuthSession } from '~/lib/auth.functions';
import { plural } from '~/org/text';
import { call } from '~/server/rpc';
import { seo } from '~/utils/seo';

export const Route = createFileRoute('/dashboard/')({
  beforeLoad: async () => {
    const session = await getAuthSession();
    if (!session) throw redirect({ to: '/sign-in', search: {} });
    return { user: session.user };
  },
  loader: () => call('listCompanies', {}),
  gcTime: 0,
  head: () => seo({ title: `Companies - ${config.name}`, noindex: true }),
  component: Companies
});

function Companies() {
  const companies = Route.useLoaderData();
  const { user } = Route.useRouteContext();
  const router = useRouter();
  const navigate = useNavigate();
  const work = useWork();
  const [local, setLocal] = useState<LocalStore | null>(null);
  useEffect(() => {
    unsavedChart().then(setLocal, () => undefined);
  }, []);
  return (
    <div className='flex min-h-dvh flex-col'>
      <SiteHeader />
      <div className='flex-1 border-t-2 border-navy'>
        <Page title='Your companies' side={<Button look='plain' onClick={() => signOut().then(() => navigate({ to: '/' }))}>Sign out {user.name}</Button>}>
          {!user.emailVerified ? <ConfirmEmail email={user.email} onDone={() => router.invalidate()} /> : null}
          {local ? (
            <section className='mb-8 flex flex-wrap items-center justify-between gap-4 bg-fog p-5'>
              <div><h2 className='display-3'>{local.name}, in this browser</h2><p className='mt-1 text-slate'>{plural(Object.keys(local.get().chart.person).length, 'person', 'people')}. Not online yet.</p></div>
              <Button disabled={work.busy} onClick={() => work.run(async () => { const companyId = await saveOnline(local); await navigate({ to: '/dashboard/$companyId/$', params: { companyId, _splat: '' } }); })}>{work.busy ? 'Saving…' : 'Save it online'}</Button>
              <Problem>{work.error}</Problem>
            </section>
          ) : null}
          {companies.length ? (
            <ul className='border-t-2 border-navy'>
              {companies.map((company) => (
                <li key={company.id} className='border-b-2 border-navy'>
                  <Link to='/dashboard/$companyId/$' params={{ companyId: company.id, _splat: '' }} className='flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 px-1 py-5 hover:bg-yellow'>
                    <span className='display-2 break-words'>{company.name}</span>
                    <span className='text-lg'>{plural(company.people, 'person', 'people')}, you’re {company.role === 'admin' ? 'an admin' : `a ${company.role}`}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className='max-w-xl text-xl'>No companies online yet. Make a chart in your browser and save it here, or open the invitation someone sent you.</p>
          )}
          <Button asChild look='line' className='mt-8'><Link to='/chart/$' params={{ _splat: '' }}>{companies.length ? 'Start another chart' : 'Make a chart'}</Link></Button>
        </Page>
      </div>
      <SiteFooter />
    </div>
  );
}
