import { useEffect, useRef, useState } from 'react';
import { cn } from '~/lib/utils';
import type * as React from 'react';

/** Keeps the space of a large picture and draws it shortly before it is
 * seen, so that the first page stays light. */
export function Later({ ratio, phone = ratio, className, children }: { ratio: number; phone?: number; className?: string; children: () => React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const watch = new IntersectionObserver(([entry]) => entry?.isIntersecting && setNear(true), { rootMargin: '900px' });
    watch.observe(box.current!);
    return () => watch.disconnect();
  }, []);
  return (
    <div ref={box} className={cn('aspect-(--phone) sm:aspect-(--wide)', className)} style={{ '--wide': ratio, '--phone': phone } as React.CSSProperties}>
      {near ? children() : null}
    </div>
  );
}
