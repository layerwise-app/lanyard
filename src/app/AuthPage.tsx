import { Link } from '@tanstack/react-router';
import type * as React from 'react';
import { SiteFooter, SiteHeader } from '~/components/Site';

/** Only addresses on this site, so a link can't send anyone elsewhere. */
export const safeNext = (value: unknown): string | undefined =>
  typeof value === 'string' && /^\/(?![/\\])[^\s\\]*$/.test(value) ? value : undefined;

export const readNext = (search: Record<string, unknown>): { next?: string; email?: string } => {
  const next = safeNext(search.next);
  return { ...(next && { next }), ...(typeof search.email === 'string' && { email: search.email.slice(0, 254) }) };
};

export function AuthPage({ title, about, children }: { title: string; about: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className='flex min-h-dvh flex-col'>
      <SiteHeader />
      <main className='grid flex-1 border-t-2 border-navy md:grid-cols-2'>
        <div className='flex flex-col justify-end gap-4 bg-yellow px-4 py-8 sm:px-10 md:py-14'>
          <h1 className='display-1 max-w-[10ch]'>{title}</h1>
          <div className='max-w-md text-lg'>{about}</div>
        </div>
        <div className='flex items-center px-4 py-10 sm:px-10'><div className='w-full max-w-md'>{children}</div></div>
      </main>
      <SiteFooter />
    </div>
  );
}

export const AuthLink = ({ to, search, children }: { to: '/sign-in' | '/sign-up' | '/forgot-password'; search?: { next?: string; email?: string }; children: React.ReactNode }) => (
  <Link to={to} search={search ?? {}} className='font-semibold underline underline-offset-4'>{children}</Link>
);
