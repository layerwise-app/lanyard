import { useId } from 'react';
import type * as React from 'react';
import { cn } from '~/lib/utils';

const box =
  'w-full border-2 border-navy bg-white px-3 text-base text-navy placeholder:text-slate focus-visible:outline-3 focus-visible:outline-offset-0 focus-visible:outline-red disabled:border-line disabled:bg-fog disabled:text-slate aria-invalid:border-red';

export const Input = ({ className, ...props }: React.ComponentProps<'input'>) => (
  <input className={cn(box, 'min-h-11', className)} {...props} />
);
export const Textarea = ({ className, ...props }: React.ComponentProps<'textarea'>) => (
  <textarea className={cn(box, 'min-h-24 py-2 leading-snug', className)} {...props} />
);
export const Select = ({ className, ...props }: React.ComponentProps<'select'>) => (
  <select
    className={cn(
      box,
      'select-arrow min-h-11 appearance-none pr-9',
      className
    )}
    {...props}
  />
);

/** A label, 1 control, and a hint or an error tied to it. */
export function Field({
  label,
  hint,
  error,
  className,
  children
}: {
  label: string;
  hint?: React.ReactNode;
  error?: string;
  className?: string;
  children: (props: { id: string; 'aria-describedby'?: string; 'aria-invalid'?: boolean }) => React.ReactNode;
}) {
  const id = useId();
  const about = hint || error ? `${id}-about` : undefined;
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <label htmlFor={id} className='text-sm font-semibold'>
        {label}
      </label>
      {children({ id, 'aria-describedby': about, ...(error && { 'aria-invalid': true }) })}
      {error ? (
        <p id={about} role='alert' className='text-sm font-semibold text-red'>
          {error}
        </p>
      ) : hint ? (
        <p id={about} className='text-sm text-slate'>
          {hint}
        </p>
      ) : null}
    </div>
  );
}

/** A message that stays on the page. */
export function Note({ tone = 'fog', className, ...props }: React.ComponentProps<'div'> & { tone?: 'fog' | 'yellow' | 'red' }) {
  return (
    <div
      className={cn(
        'px-4 py-3 text-base',
        { fog: 'bg-fog text-navy', yellow: 'bg-yellow text-navy', red: 'on-dark bg-red text-white' }[tone],
        className
      )}
      {...props}
    />
  );
}
