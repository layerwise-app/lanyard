import { type VariantProps, cva } from 'class-variance-authority';
import { Slot } from 'radix-ui';
import type * as React from 'react';
import { cn } from '~/lib/utils';

/** Flat blocks. A disabled button keeps readable text and loses its fill. */
export const buttonStyle = cva(
  'inline-flex shrink-0 items-center justify-center gap-2 text-center font-semibold leading-tight transition-colors duration-150 select-none disabled:cursor-not-allowed disabled:border-line disabled:bg-fog disabled:text-slate',
  {
    variants: {
      look: {
        navy: 'border-2 border-navy bg-navy text-white hover:bg-yellow hover:text-navy',
        yellow: 'border-2 border-yellow bg-yellow text-navy hover:border-navy hover:bg-navy hover:text-white',
        red: 'border-2 border-red bg-red text-white hover:border-navy hover:bg-navy',
        line: 'border-2 border-navy bg-white text-navy hover:bg-navy hover:text-white aria-pressed:bg-navy aria-pressed:text-white',
        dark: 'border-2 border-white bg-navy text-white hover:bg-white hover:text-navy aria-pressed:bg-white aria-pressed:text-navy',
        plain: 'underline decoration-1 underline-offset-4 hover:decoration-[3px] disabled:border-0 disabled:bg-transparent'
      },
      size: { sm: 'min-h-9 px-3 text-sm', md: 'min-h-11 px-4 text-base', lg: 'min-h-14 px-6 text-lg', none: 'min-h-6 p-0' }
    },
    defaultVariants: { look: 'navy', size: 'md' }
  }
);

export function Button({
  className,
  look,
  size,
  asChild,
  type,
  ...props
}: React.ComponentProps<'button'> & VariantProps<typeof buttonStyle> & { asChild?: boolean }) {
  const Comp = asChild ? Slot.Root : 'button';
  return (
    <Comp
      className={cn(buttonStyle({ look, size: size ?? (look === 'plain' ? 'none' : 'md') }), className)}
      {...(!asChild && { type: type ?? 'button' })}
      {...props}
    />
  );
}
