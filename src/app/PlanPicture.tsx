import { useMemo } from 'react';
import { drawPlan } from '~/draw/plan';
import { layoutPlan } from '~/draw/plan-layout';
import { SvgPainter } from '~/draw/svg';
import { fitPlan } from '~/draw/view';
import { cn } from '~/lib/utils';
import { movedOn } from '~/org/sheet';
import type { Chart } from '~/org/types';

/** The plan as a still picture, also drawn on the server. */
export function PlanPicture({ chart, before, ratio, width = 1200, base, label, className, lit, way }: { chart: Chart; before?: Chart; ratio: number; width?: number; base?: string; label: string; className?: string; lit?: string[]; way?: string[] }) {
  const height = Math.round(width / ratio);
  const html = useMemo(() => {
    const sheet = before ? movedOn(before, chart) : null;
    const layout = layoutPlan(chart, ratio, sheet?.left);
    const painter = new SvgPainter({ base, prefix: `p${width}${Math.round(ratio * 100)}` });
    drawPlan(painter, chart, layout, fitPlan(layout, width, height, width < 600 ? 6 : 14), { screen: { w: width, h: height }, ...(sheet && { moved: sheet.moved, sheet: 1 }), ...((lit || way) && { lit: lit ?? way, way, dark: 1, drawn: 1 }) });
    return painter.body();
  }, [chart, before, ratio, width, base, lit, way]);
  return <svg viewBox={`0 0 ${width} ${height}`} role='img' aria-label={label} className={cn('block h-auto w-full', className)} dangerouslySetInnerHTML={{ __html: html }} />;
}
