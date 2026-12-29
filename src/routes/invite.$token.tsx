import { Link, createFileRoute, useNavigate } from '@tanstack/react-router';
import { AuthLink, AuthPage } from '~/app/AuthPage';
import { Problem, useWork } from '~/app/bits';
import { Button } from '~/components/ui/button';
import { signOut } from '~/lib/auth-client';
import { getAuthSession } from '~/lib/auth.functions';
import { call } from '~/server/rpc';
import { seo } from '~/utils/seo';

export const Route = createFileRoute('/invite/$token')({
  loader: async ({ params }) => {
    const [invitation, session] = await Promise.all([call('readInvitation', { token: params.token }), getAuthSession()]);
    return { invitation, email: session?.user.email ?? '' };
  },
  gcTime: 0,
  headers: () => ({ 'x-robots-tag': 'noindex, nofollow', 'referrer-policy': 'no-referrer' }),
  head: () => seo({ title: 'Your invitation', noindex: true }),
  component: Invite
});

const states = {
  gone: ['Not a real invitation.', 'It may have been canceled, or the link was cut off on the way. Ask for a new one.'],
  used: ['Already used.', 'An invitation works 1 time. If it was you, sign in and the company is there.'],
  expired: ['Too old.', 'Invitations work for 7 days. Ask for a new one.']
} as const;

function Invite() {
  const { invitation, email } = Route.useLoaderData();
  const { token } = Route.useParams();
  const navigate = useNavigate();
  const work = useWork();
  if (invitation.state !== 'open')
    return <AuthPage title={states[invitation.state][0]} about={states[invitation.state][1]}>{email ? <Button asChild><Link to='/dashboard'>See your companies</Link></Button> : <AuthLink to='/sign-in'>Sign in</AuthLink>}</AuthPage>;
  const next = `/invite/${token}`;
  const right = email.toLowerCase() === invitation.email;
  return (
    <AuthPage title={`Join ${invitation.company}.`} about={`${invitation.by} invited ${invitation.email} as ${invitation.role === 'admin' ? 'an admin' : `a ${invitation.role}`}.`}>
      <div className='flex flex-col items-start gap-5'>
        {email && right ? (
          <>
            <p className='text-lg'>You’re signed in as {email}.</p>
            <Button size='lg' disabled={work.busy} onClick={() => work.run(async () => { const { companyId } = await call('acceptInvitation', { token }); await navigate({ to: '/dashboard/$companyId/$', params: { companyId, _splat: '' } }); })}>{work.busy ? 'Joining…' : `Join ${invitation.company}`}</Button>
          </>
        ) : email ? (
          <>
            <p className='text-lg'>You’re signed in as {email}, but this invitation is for {invitation.email}.</p>
            <Button onClick={() => signOut().then(() => navigate({ to: '/sign-in', search: { next, email: invitation.email } }))}>Sign in as {invitation.email}</Button>
          </>
        ) : (
          <>
            <Button size='lg' onClick={() => navigate({ to: '/sign-up', search: { next, email: invitation.email } })}>Make an account</Button>
            <p>Already have 1? <AuthLink to='/sign-in' search={{ next, email: invitation.email }}>Sign in</AuthLink></p>
          </>
        )}
        <Problem>{work.error}</Problem>
      </div>
    </AuthPage>
  );
}
