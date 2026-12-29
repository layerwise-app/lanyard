import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import { AuthLink, AuthPage, readNext } from '~/app/AuthPage';
import { Problem, useWork } from '~/app/bits';
import { Button } from '~/components/ui/button';
import { Field, Input } from '~/components/ui/field';
import { track } from '~/lib/analytics';
import { authClient } from '~/lib/auth-client';
import { seo } from '~/utils/seo';

export const Route = createFileRoute('/sign-in')({
  validateSearch: readNext,
  head: () => seo({ title: 'Sign in', noindex: true }),
  component: SignIn
});

function SignIn() {
  const search = Route.useSearch();
  const navigate = useNavigate();
  const work = useWork();
  const [email, setEmail] = useState(search.email ?? '');
  const [password, setPassword] = useState('');
  return (
    <AuthPage title='Welcome back.' about='Charts in this browser stay here, signed in or not.'>
      <form className='flex flex-col gap-5' onSubmit={(event) => {
        event.preventDefault();
        void work.run(async () => {
          const { error } = await authClient.signIn.email({ email, password });
          if (error) throw new Error(error.status === 429 ? 'Too many tries. Wait a minute and try again.' : error.status === 401 ? 'This email and password don’t go together.' : 'Signing in didn’t work. Try again.');
          track('login_completed', { method: 'password' });
          await navigate({ href: search.next ?? '/dashboard' });
        });
      }}>
        <Field label='Email'>{(p) => <Input {...p} type='email' autoComplete='email' required value={email} onChange={(e) => setEmail(e.target.value)} />}</Field>
        <Field label='Password'>{(p) => <Input {...p} type='password' autoComplete='current-password' required value={password} onChange={(e) => setPassword(e.target.value)} />}</Field>
        <Problem>{work.error}</Problem>
        <Button type='submit' size='lg' disabled={work.busy}>{work.busy ? 'Signing in…' : 'Sign in'}</Button>
        <p className='flex flex-wrap justify-between gap-3'><AuthLink to='/forgot-password' search={email ? { email } : {}}>Forgot your password?</AuthLink><AuthLink to='/sign-up' search={search}>Make an account</AuthLink></p>
      </form>
    </AuthPage>
  );
}
