import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { drawPlan } from '~/draw/plan';
import { fitPlan, layoutPlan } from '~/draw/plan-layout';
import { SvgPainter } from '~/draw/svg';
import { marginFor, phoneRatio } from '~/draw/view';
import { cn } from '~/lib/utils';
import { movedOn } from '~/org/sheet';
import type { Chart } from '~/org/types';

type Props = { chart: Chart; before?: Chart; ratio: number; width?: number; base?: string; label: string; className?: string; lit?: string[]; way?: string[] };

/** The plan as a still picture, also drawn on the server. */
export function PlanPicture({ className, ...props }: Props) {
  return (
    <>
      <Picture {...props} className={cn(className, 'max-sm:hidden')} />
      <Picture {...props} ratio={phoneRatio} width={360} className={cn(className, 'sm:hidden')} />
    </>
  );
}

function Picture({ chart, before, ratio, width = 1200, base, label, className, lit, way }: Props) {
  const svg = useRef<SVGSVGElement>(null);
  const id = useId().replace(/\W/g, '');
  // Drawn at the width it is shown, so that names keep their size. The server
  // doesn't know the width, and starts with a likely one.
  const [w, setW] = useState(width);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      const shown = entry!.contentRect.width;
      if (shown) setW(Math.max(280, Math.floor(shown / 20) * 20));
    });
    observer.observe(svg.current!);
    return () => observer.disconnect();
  }, []);
  const h = w / ratio;
  const html = useMemo(() => {
    const sheet = before ? movedOn(before, chart) : null;
    const margin = marginFor(w);
    const layout = layoutPlan(chart, ratio, sheet?.left, [{ w, h, margin }]);
    const painter = new SvgPainter({ base, prefix: `p${id}` });
    drawPlan(painter, chart, layout, fitPlan(layout, w, h, margin), { screen: { w, h }, ...(sheet && { moved: sheet.moved, sheet: 1 }), ...((lit || way) && { lit: lit ?? way, way, dark: 1, drawn: 1 }) });
    return painter.body();
  }, [chart, before, ratio, w, h, id, base, lit, way]);
  return <svg ref={svg} viewBox={`0 0 ${w} ${h}`} role='img' aria-label={label} className={cn('block h-auto w-full', className)} dangerouslySetInnerHTML={{ __html: html }} />;
}
