import { type ErrorComponentProps, Link, useRouter } from '@tanstack/react-router';
import { useEffect } from 'react';
import { Button } from './ui/button';

/** Says what happened in plain words. Only messages written for people are
 * shown; everything else goes to the console. */
export function DefaultCatchBoundary({ error }: ErrorComponentProps) {
  const router = useRouter();
  useEffect(() => console.error(error), [error]);
  const known = error instanceof Error && error.name === 'OrgError' ? error.message : '';
  return (
    <main className='on-dark flex min-h-dvh flex-col items-start justify-center gap-6 bg-red px-4 py-20 text-white sm:px-10'>
      <h1 className='display-1 max-w-[14ch]'>{known ? 'This page can’t open.' : 'Something broke.'}</h1>
      <p className='max-w-xl text-xl'>{known || 'It’s our fault, not yours. Your chart is safe. Try again, and if it keeps happening, reload the page.'}</p>
      <div className='flex flex-wrap gap-3'>
        <Button look='yellow' onClick={() => router.invalidate()}>Try again</Button>
        <Button asChild look='line'><Link to='/'>Go to the start</Link></Button>
      </div>
    </main>
  );
}
