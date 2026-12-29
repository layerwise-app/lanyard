import { Dialog as Radix } from 'radix-ui';
import type * as React from 'react';
import { cn } from '~/lib/utils';
import { Close } from './marks';

export function Dialog({
  open,
  onClose,
  title,
  about,
  wide,
  children
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  about?: React.ReactNode;
  wide?: boolean;
  children: React.ReactNode;
}) {
  return (
    <Radix.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <Radix.Portal>
        <Radix.Overlay className='fixed inset-0 z-40 bg-navy/75' />
        <Radix.Content
          className={cn(
            'scroll-quiet fixed inset-x-0 bottom-0 z-50 max-h-[92dvh] overflow-y-auto border-2 border-navy bg-white text-navy sm:inset-x-auto sm:top-1/2 sm:bottom-auto sm:left-1/2 sm:w-[calc(100vw-3rem)] sm:-translate-x-1/2 sm:-translate-y-1/2',
            wide ? 'sm:max-w-4xl' : 'sm:max-w-xl'
          )}
          {...(!about && { 'aria-describedby': undefined })}
        >
          <div className='sticky top-0 z-10 flex items-start justify-between gap-4 bg-yellow px-5 py-4'>
            <Radix.Title className='display-3'>{title}</Radix.Title>
            <Radix.Close className='-m-1.5 p-1.5 hover:bg-navy hover:text-white' aria-label='Close'>
              <Close />
            </Radix.Close>
          </div>
          <div className='flex flex-col gap-5 p-5'>
            {about ? <Radix.Description className='text-base text-slate'>{about}</Radix.Description> : null}
            {children}
          </div>
        </Radix.Content>
      </Radix.Portal>
    </Radix.Root>
  );
}
