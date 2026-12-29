import { memo, useMemo } from 'react';
import { drawFlag } from '~/draw/flag';
import { photoUrl } from '~/draw/painter';
import { SvgPainter } from '~/draw/svg';
import { cn } from '~/lib/utils';
import { initials } from '~/org/text';
import type { Person } from '~/org/types';

/** Initials as a signal flag. The same drawing as on the plan. */
export const Flag = memo(function Flag({ name, className }: { name: string; className?: string }) {
  const html = useMemo(() => {
    const code = [...initials(name)].map((char) => char.codePointAt(0)!.toString(36)).join('-');
    const painter = new SvgPainter({ prefix: `flag-${code}-` });
    drawFlag(painter, name, 0, 0, 100);
    return painter.body();
  }, [name]);
  return <svg viewBox='0 0 100 100' aria-hidden='true' className={cn('block size-full', className)} dangerouslySetInnerHTML={{ __html: html }} />;
});

export function Face({
  person,
  base,
  pixels = 96,
  className,
  alt
}: {
  person: Pick<Person, 'name' | 'photo' | 'photoAlt'>;
  base?: string;
  pixels?: number;
  className?: string;
  /** Only where the portrait stands without a name next to it. */
  alt?: string;
}) {
  return (
    <span className={cn('relative block aspect-square shrink-0 overflow-hidden bg-fog outline-1 -outline-offset-1 outline-navy/40', className)}>
      {person.photo ? (
        <img src={photoUrl(person.photo, pixels, base)} alt={alt ?? ''} width={pixels} height={pixels} loading='lazy' decoding='async' className='absolute inset-0 size-full object-cover' />
      ) : (
        <Flag name={person.name} />
      )}
    </span>
  );
}
