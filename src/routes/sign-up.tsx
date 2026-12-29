import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { AuthLink, AuthPage, readNext } from '~/app/AuthPage';
import { Problem, useWork } from '~/app/bits';
import { saveOnline, unsavedChart } from '~/app/keep';
import type { LocalStore } from '~/app/local';
import { Button } from '~/components/ui/button';
import { Field, Input } from '~/components/ui/field';
import { track } from '~/lib/analytics';
import { authClient } from '~/lib/auth-client';
import { plural } from '~/org/text';
import { call } from '~/server/rpc';
import { seo } from '~/utils/seo';

export const Route = createFileRoute('/sign-up')({
  validateSearch: readNext,
  head: () => seo({ title: 'Make an account', noindex: true }),
  component: SignUp
});

function SignUp() {
  const search = Route.useSearch();
  const navigate = useNavigate();
  const work = useWork();
  const [name, setName] = useState('');
  const [email, setEmail] = useState(search.email ?? '');
  const [password, setPassword] = useState('');
  const [local, setLocal] = useState<LocalStore | null>(null);
  useEffect(() => {
    unsavedChart().then(setLocal, () => undefined);
  }, []);
  // An invitation comes first; the chart in this browser can follow later.
  const bring = local && !search.next ? local : null;
  return (
    <AuthPage title='Bring your crew.' about={bring ? <p><strong className='font-semibold'>{bring.name}</strong>, with {plural(Object.keys(bring.get().chart.person).length, 'person', 'people')}, comes along from this browser.</p> : 'An account keeps your chart online and lets you invite people. It’s free.'}>
      <form className='flex flex-col gap-5' onSubmit={(event) => {
        event.preventDefault();
        void work.run(async () => {
          const { error } = await authClient.signUp.email({ name, email, password });
          if (error) throw new Error(error.code?.includes('EXISTS') ? 'There is already an account with this email. Sign in instead.' : error.code?.includes('PASSWORD') ? 'Choose a password with 8 to 128 characters.' : error.status === 429 ? 'Too many tries. Wait a minute and try again.' : 'The account couldn’t be made. Try again.');
          track('signup_completed', { method: 'password' });
          // The account exists from here on, so nothing below may stop it.
          await call('sendConfirmation', {}).catch(() => undefined);
          if (search.next) return navigate({ href: search.next });
          const companyId = bring ? await saveOnline(bring).catch(() => '') : '';
          if (companyId) return navigate({ to: '/dashboard/$companyId/$', params: { companyId, _splat: '' } });
          return navigate({ to: '/dashboard' });
        });
      }}>
        <Field label='Your name'>{(p) => <Input {...p} autoComplete='name' required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />}</Field>
        <Field label='Email'>{(p) => <Input {...p} type='email' autoComplete='email' required value={email} onChange={(e) => setEmail(e.target.value)} />}</Field>
        <Field label='Password' hint='At least 8 characters.'>{(p) => <Input {...p} type='password' autoComplete='new-password' minLength={8} maxLength={128} required value={password} onChange={(e) => setPassword(e.target.value)} />}</Field>
        <Problem>{work.error}</Problem>
        <Button type='submit' size='lg' disabled={work.busy}>{work.busy ? 'Making your account…' : 'Make an account'}</Button>
        <p>Already have 1? <AuthLink to='/sign-in' search={search}>Sign in</AuthLink></p>
      </form>
    </AuthPage>
  );
}
