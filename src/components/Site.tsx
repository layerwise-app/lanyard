import { Link } from '@tanstack/react-router';
import { config } from '~/lanyard.config';
import { useSession } from '~/lib/auth-client';
import { LogoMark } from './Logo';

const item = 'px-1 py-2 font-semibold underline-offset-4 hover:underline aria-[current=page]:underline aria-[current=page]:decoration-[3px]';

/** The header of public pages. */
export function SiteHeader() {
  const { data } = useSession();
  return (
    <header className='no-print flex h-16 items-center justify-between gap-4 px-4 sm:px-6'>
      <Link to='/' className='flex items-center gap-2.5' aria-label={`${config.name}, home`}>
        <LogoMark />
        <span className='font-display text-xl tracking-tight max-[359px]:sr-only'>{config.name}</span>
      </Link>
      <nav aria-label='Main' className='flex items-center gap-3 text-[15px] sm:gap-6'>
        {config.parts.templates ? (
          <Link to='/templates' className={item}>
            Templates
          </Link>
        ) : null}
        <Link to='/chart/$' params={{ _splat: '' }} className={`${item} hidden sm:block`}>
          Your chart
        </Link>
        {data ? (
          <Link to='/dashboard' className={item}>
            Companies
          </Link>
        ) : (
          <Link to='/sign-in' className={item}>
            Sign in
          </Link>
        )}
      </nav>
    </header>
  );
}

/** The badge that every public page carries. */
export function PoweredBy({ dark = false }: { dark?: boolean }) {
  return (
    <a href='https://layerwise.app' target='_blank' rel='noopener' className='block w-fit'>
      <img
        src={dark ? 'https://layerwise.app/powered-by-dark.png' : 'https://layerwise.app/powered-by.png'}
        alt='Powered by Layerwise'
        width={174}
        height={28}
        loading='lazy'
      />
    </a>
  );
}

export function SiteFooter() {
  return (
    <footer className='on-dark no-print bg-navy text-white'>
      <div className='grid gap-10 px-4 py-12 sm:px-6 md:grid-cols-[1fr_auto] md:items-end'>
        <div>
          <p className='display-2 max-w-[14ch]'>{config.name} keeps everyone findable.</p>
          <nav aria-label='Footer' className='mt-8 flex flex-wrap gap-x-6 gap-y-2'>
            <Link to='/sample/$' params={{ _splat: '' }} className={item}>
              Sample company
            </Link>
            {config.parts.templates ? (
              <Link to='/templates' className={item}>
                Org chart templates
              </Link>
            ) : null}
            <Link to='/chart/$' params={{ _splat: 'import' }} className={item}>
              Paste a list
            </Link>
            <Link to='/sign-up' className={item}>
              Make an account
            </Link>
          </nav>
        </div>
        <div className='flex flex-col gap-4 md:items-end'>
          <p className='max-w-xs text-sm text-white/85 md:text-right'>Tolliver Ferries is made up, and so are its 118 people. The portraits are stock photos, listed in the README.</p>
          <PoweredBy dark />
        </div>
      </div>
    </footer>
  );
}
