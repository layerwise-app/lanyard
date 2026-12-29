import { Link } from '@tanstack/react-router';
import { Button } from './ui/button';
import { SiteFooter, SiteHeader } from './Site';

export function NotFound({ title = 'No such room on this deck.', about = 'The address may be old or mistyped.' }: { title?: string; about?: string }) {
  return (
    <div className='flex min-h-dvh flex-col'>
      <SiteHeader />
      <main className='flex flex-1 flex-col items-start justify-center gap-6 bg-yellow px-4 py-20 sm:px-10'>
        <h1 className='display-1 max-w-[12ch]'>{title}</h1>
        <p className='max-w-lg text-xl'>{about}</p>
        <div className='flex flex-wrap gap-3'>
          <Button asChild><Link to='/'>Go to the start</Link></Button>
          <Button asChild look='line'><Link to='/chart/$' params={{ _splat: '' }}>Open your chart</Link></Button>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
