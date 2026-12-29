import { cn } from '~/lib/utils';

/** A lanyard clip seen from above that is also a deck plan: 1 hull, 3 rooms. */
export function LogoMark({ className }: { className?: string }) {
  return <img src='/logo.svg' alt='' width={32} height={32} className={cn('size-8', className)} />;
}
