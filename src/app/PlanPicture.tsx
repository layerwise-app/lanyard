import { useMemo } from 'react';
import { drawPlan } from '~/draw/plan';
import { layoutPlan } from '~/draw/plan-layout';
import { SvgPainter } from '~/draw/svg';
import { fitPlan } from '~/draw/view';
import { cn } from '~/lib/utils';
import { indexOf } from '~/org/query';
import { compare } from '~/org/sheet';
import type { Chart } from '~/org/types';

/** The plan as a still picture, also drawn on the server. */
export function PlanPicture({ chart, before, ratio, width = 1200, base, label, className, lit, way }: { chart: Chart; before?: Chart; ratio: number; width?: number; base?: string; label: string; className?: string; lit?: string[]; way?: string[] }) {
  const height = Math.round(width / ratio);
  const html = useMemo(() => {
    const left = new Map<string, string[]>();
    let moved: Set<string> | undefined;
    if (before) {
      const diff = compare(before, chart);
      const was = indexOf(before);
      for (const { id } of diff.teams) {
        const team = was.teamOf(id)?.id;
        if (team && chart.team[team]) left.set(team, [...(left.get(team) ?? []), id]);
      }
      moved = new Set([...diff.teams, ...diff.bosses].map((item) => item.id));
    }
    const layout = layoutPlan(chart, ratio, before ? left : undefined);
    const painter = new SvgPainter({ base, prefix: `p${width}${Math.round(ratio * 100)}` });
    drawPlan(painter, chart, layout, fitPlan(layout, width, height, width < 600 ? 6 : 14), { screen: { w: width, h: height }, ...(moved && { moved, sheet: 1 }), ...((lit || way) && { lit: lit ?? way, way, dark: 1, drawn: 1 }) });
    return painter.body();
  }, [chart, before, ratio, width, base, lit, way]);
  return <svg viewBox={`0 0 ${width} ${height}`} role='img' aria-label={label} className={cn('block h-auto w-full', className)} dangerouslySetInnerHTML={{ __html: html }} />;
}
