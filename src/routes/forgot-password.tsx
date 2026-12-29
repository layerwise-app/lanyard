import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import { AuthLink, AuthPage, readNext } from '~/app/AuthPage';
import { Problem, useWork } from '~/app/bits';
import { Button } from '~/components/ui/button';
import { Field, Input } from '~/components/ui/field';
import { authClient } from '~/lib/auth-client';
import { call } from '~/server/rpc';
import { seo } from '~/utils/seo';

export const Route = createFileRoute('/forgot-password')({
  validateSearch: readNext,
  head: () => seo({ title: 'Reset your password', noindex: true }),
  component: Forgot
});

function Forgot() {
  const navigate = useNavigate();
  const work = useWork();
  const [email, setEmail] = useState(Route.useSearch().email ?? '');
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const send = () =>
    work.run(async () => {
      const mail = await call('sendReset', { email });
      if (!mail.sent) throw new Error(mail.why);
      setSent(true);
    });
  return (
    <AuthPage title='A new password.' about={sent ? `If ${email} has an account, a 6-digit code is on its way there. It works for 5 minutes.` : 'We email you a code, and you choose a new password here.'}>
      {!sent ? (
        <form className='flex flex-col gap-5' onSubmit={(event) => { event.preventDefault(); void send(); }}>
          <Field label='Email'>{(p) => <Input {...p} type='email' autoComplete='email' required value={email} onChange={(e) => setEmail(e.target.value)} />}</Field>
          <Problem>{work.error}</Problem>
          <Button type='submit' size='lg' disabled={work.busy}>{work.busy ? 'Sending…' : 'Send the code'}</Button>
        </form>
      ) : (
        <form className='flex flex-col gap-5' onSubmit={(event) => {
          event.preventDefault();
          void work.run(async () => {
            const { error } = await authClient.emailOtp.resetPassword({ email, otp: code.trim(), password });
            if (error) throw new Error('This code doesn’t match or is older than 5 minutes. Send a new one.');
            await navigate({ to: '/sign-in', search: { email } });
          });
        }}>
          <Field label='Code'>{(p) => <Input {...p} inputMode='numeric' autoComplete='one-time-code' required maxLength={6} pattern='[0-9]{6}' className='w-40 text-lg tracking-widest' value={code} onChange={(e) => setCode(e.target.value)} />}</Field>
          <Field label='New password' hint='At least 8 characters.'>{(p) => <Input {...p} type='password' autoComplete='new-password' minLength={8} maxLength={128} required value={password} onChange={(e) => setPassword(e.target.value)} />}</Field>
          <Problem>{work.error}</Problem>
          <Button type='submit' size='lg' disabled={work.busy}>{work.busy ? 'Saving…' : 'Save the new password'}</Button>
          <Button look='plain' className='self-start' disabled={work.busy} onClick={send}>Send a new code</Button>
        </form>
      )}
      <p className='mt-6'><AuthLink to='/sign-in'>Back to signing in</AuthLink></p>
    </AuthPage>
  );
}
