import { useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type * as React from 'react';
import { CanvasPainter, Pictures, loadFonts } from '~/draw/canvas';
import { type Placed, type PlanState, type View, drawPlan, faceCenter, toScreen } from '~/draw/plan';
import { type Box, type PlanLayout, type Room, type Space, fitPlan, layoutPlan } from '~/draw/plan-layout';
import { plate } from '~/draw/plate';
import { measure } from '~/draw/text';
import { drawTree, nodeBox } from '~/draw/tree';
import { layoutTree } from '~/draw/tree-layout';
import { fitTree, frame, marginFor, ratioFor, spacesFor, wholePlan } from '~/draw/view';
import { indexOf } from '~/org/query';
import type { Chart } from '~/org/types';

export type CanvasHandle = {
  zoom: (by: number) => void;
  fit: () => void;
  /** Brings a person, an open job, or a team into view. */
  show: (id: string) => void;
  focus: () => void;
};

type Props = {
  mode: 'plan' | 'tree';
  chart: Chart;
  /** People drawn where they were before a what-if move, by team. */
  left?: Map<string, string[]>;
  moved?: Set<string>;
  chosen?: string;
  chosenTeam?: string;
  lit?: string[];
  way?: string[];
  photoBase: string;
  /** On the landing page the wheel scrolls the page, not the plan. */
  embedded?: boolean;
  canMove: boolean;
  onPick: (id: string) => void;
  onPickTeam: (id: string) => void;
  onNothing: () => void;
  onDrop: (id: string, teamId: string) => void;
  onDropTeam: (id: string, teamId: string) => void;
  onKey?: (key: string, chosen: string) => boolean;
  label: string;
  handle?: React.Ref<CanvasHandle>;
  /** Shown until the canvas has drawn, for the first paint without script. */
  children?: React.ReactNode;
};

type Tween = { start: number; ms: number; step: (t: number) => void; end?: () => void };
const ease = (t: number) => 1 - (1 - t) ** 3;
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

type Drag =
  | { kind: 'pan'; x: number; y: number; view: View; far: boolean }
  | { kind: 'person' | 'team'; id: string; x: number; y: number; nowX: number; nowY: number; lifted: boolean; touch: boolean; target: string }
  | { kind: 'pinch'; distance: number; view: View; cx: number; cy: number };

export function ChartCanvas(props: Props) {
  const { mode, chart, left, moved, lit, way, chosen, chosenTeam, embedded, canMove, handle } = props;
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [ready, setReady] = useState(false);
  const [spoken, setSpoken] = useState('');
  const [ratio, setRatio] = useState(0);
  const [spaces, setSpaces] = useState<Space[]>([]);
  const stage = useRef({ w: 0, h: 0 });

  const plan = useMemo(() => (ratio && mode === 'plan' ? layoutPlan(chart, ratio, left, spaces) : null), [chart, ratio, left, mode, spaces]);
  const tree = useMemo(() => (ratio && mode === 'tree' ? layoutTree(chart, { ratio: Math.max(0.5, Math.min(ratio, 2.2)) }) : null), [chart, ratio, mode]);

  // Everything that changes many times a second lives here, outside React.
  const live = useRef({
    view: { k: 1, x: 0, y: 0 } as View,
    fitted: true,
    shownPlan: null as PlanLayout | null,
    dark: 0,
    drawn: 1,
    lit: [] as string[],
    way: undefined as string[] | undefined,
    sheet: 0,
    hover: '',
    placed: new Map<string, Placed>(),
    tweens: new Map<string, Tween>(),
    drag: null as Drag | null,
    pointers: new Map<string, { x: number; y: number }>(),
    asked: 0,
    press: 0,
    pictures: null as Pictures | null,
    wasTree: false
  });
  const latest = useRef({ ...props, size, plan, tree });
  latest.current = { ...props, size, plan, tree };

  const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const ask = useRef(() => {});
  ask.current = () => {
    const l = live.current;
    if (!l.asked) l.asked = requestAnimationFrame(tick);
  };
  const draw = () => ask.current();

  const animate = (name: string, ms: number, step: (t: number) => void, end?: () => void) => {
    const l = live.current;
    l.tweens.delete(name);
    if (still() || ms === 0) {
      step(1);
      end?.();
    } else l.tweens.set(name, { start: 0, ms, step, end });
    draw();
  };

  function tick(time: number) {
    const l = live.current;
    l.asked = 0;
    for (const [name, tween] of l.tweens) {
      tween.start ||= time;
      const t = Math.min(1, (time - tween.start) / tween.ms);
      tween.step(ease(t));
      if (t === 1) {
        l.tweens.delete(name);
        tween.end?.();
      }
    }
    paint();
    if (l.tweens.size) draw();
  }

  function paint() {
    const l = live.current;
    const now = latest.current;
    const ctx = canvas.current?.getContext('2d');
    if (!ctx || !now.size.w || !l.pictures) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, now.size.w, now.size.h);
    const painter = new CanvasPainter(ctx, l.pictures, dpr);
    const drag = l.drag && (l.drag.kind === 'person' || l.drag.kind === 'team') && l.drag.lifted ? l.drag : null;
    const state: PlanState = {
      hover: l.hover,
      chosen: now.chosen,
      chosenTeam: now.chosenTeam,
      lit: l.lit,
      way: l.way,
      dark: l.dark,
      drawn: l.drawn,
      moved: now.moved,
      sheet: l.sheet,
      target: drag?.target,
      lifted: drag?.kind === 'person' ? drag.id : undefined,
      screen: now.size,
      // The zoom buttons stand in a column until the panel moves to the side.
      avoid: window.innerWidth < 1024 ? { x: now.size.w - 60, y: 0, w: 60, h: 142 } : { x: now.size.w - 146, y: 0, w: 146, h: 62 }
    };
    if (now.mode === 'tree' && now.tree) {
      drawTree(painter, now.chart, now.tree, l.view, state);
    } else if (l.shownPlan) {
      l.placed = drawPlan(painter, now.chart, l.shownPlan, l.view, state);
      if (drag) drawLifted(painter, drag, now.chart, l.shownPlan);
    }
  }

  function drawLifted(painter: CanvasPainter, drag: Extract<Drag, { kind: 'person' | 'team' }>, now: Chart, layout: PlanLayout) {
    const { nameOf } = indexOf(now);
    const x = drag.nowX;
    const y = drag.nowY;
    const target = drag.target ? now.team[drag.target]?.name : '';
    if (drag.kind === 'person') {
      const person = now.person[drag.id];
      const s = 64;
      painter.rect(x - s / 2 - 4, y - s / 2 - 4, s + 8, s + 8, { fill: '#cf2318' });
      if (person) {
        if (!person.photo || !painter.photo(person.photo, x - s / 2, y - s / 2, s)) painter.flag(person.name, x - s / 2, y - s / 2, s);
      } else painter.rect(x - s / 2, y - s / 2, s, s, { fill: '#ffffff' });
    } else {
      const room = layout.rooms.find((r) => r.teamId === drag.id);
      if (room) {
        const b = toScreen(room, live.current.view);
        painter.rect(b.x + x - drag.x, b.y + y - drag.y, b.w, b.h, { stroke: '#cf2318', width: 4 });
      }
    }
    const text = `${drag.kind === 'person' ? nameOf(drag.id) : (now.team[drag.id]?.name ?? '')}${target ? ` → ${target}` : ''}`;
    // Beside the finger, or above it where the screen ends.
    const wide = measure(text, 'strong', 14) + 20;
    const fits = x + 40 + wide < latest.current.size.w;
    const left = fits ? x + 40 : Math.max(4, latest.current.size.w - wide - 4);
    const top = fits ? y - 14 : Math.max(4, y - 72);
    painter.rect(left, top, wide, 28, { fill: '#cf2318' });
    painter.text(text, left + 10, top + 19, 'strong', 14, '#ffffff');
  }

  // The size of the space, watched so that panels can open and close.
  useLayoutEffect(() => {
    const element = box.current!;
    const around = element.closest('[data-stage]') ?? element;
    const read = () => {
      const { width, height } = element.getBoundingClientRect();
      setSize((now) => (Math.abs(now.w - width) < 0.5 && Math.abs(now.h - height) < 0.5 ? now : { w: width, h: height }));
      // The rooms are laid out for the space with every panel closed, so that
      // opening 1 never moves a room to another place.
      const all = around.getBoundingClientRect();
      if (!all.width) return;
      const high = all.height - (around.querySelector('[data-bar]')?.clientHeight ?? 0);
      stage.current = { w: all.width, h: high };
      const next = spacesFor(all.width, high);
      setRatio(ratioFor(all.width, high));
      setSpaces((now) => (JSON.stringify(now) === JSON.stringify(next) ? now : next));
    };
    read();
    const observer = new ResizeObserver(read);
    observer.observe(element);
    observer.observe(around);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const l = live.current;
    l.pictures = new Pictures(draw, props.photoBase);
    let on = true;
    loadFonts().finally(() => {
      if (!on) return;
      l.pictures?.forgetFlags();
      setReady(true);
      draw();
    });
    return () => {
      on = false;
      cancelAnimationFrame(l.asked);
      l.asked = 0;
    };
  }, [props.photoBase]);

  useLayoutEffect(() => {
    const element = canvas.current!;
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    element.width = Math.round(size.w * dpr);
    element.height = Math.round(size.h * dpr);
    if (ready) paint();
  }, [size, ready]);

  const fitView = (): View => {
    const now = latest.current;
    const { w, h } = now.size;
    if (now.mode === 'tree' && now.tree) return fitTree(now.tree, w, h);
    return now.plan ? wholePlan(now.plan, w, h, stage.current, now.plan.rooms.find((room) => room.teamId === now.chosenTeam || room.spots.some((spot) => spot.id === now.chosen && spot.kind !== 'second'))) : live.current.view;
  };
  const go = (to: View, ms = 420) => {
    const from = { ...live.current.view };
    animate('view', ms, (t) => {
      // Zoom moves by ratio, so that it feels even from start to end.
      const k = from.k * (to.k / from.k) ** t;
      const at = Math.abs(to.k - from.k) < 1e-6 ? t : (k - from.k) / (to.k - from.k);
      live.current.view = { k, x: mix(from.x, to.x, at), y: mix(from.y, to.y, at) };
    });
  };

  // A new drawing: rooms slide from where they were to where they are now.
  useLayoutEffect(() => {
    const l = live.current;
    if (!plan && !tree) return;
    const first = !l.shownPlan && !l.wasTree;
    if (tree || !plan) {
      l.wasTree = true;
      l.shownPlan = null;
      l.view = fitView();
      l.fitted = true;
      draw();
      return;
    }
    const before = l.shownPlan;
    l.wasTree = false;
    if (first || !before || before.tall !== plan.tall) {
      l.shownPlan = plan;
      l.view = fitView();
      l.fitted = true;
      draw();
      return;
    }
    if (l.fitted) go(fitView(), 380);
    const old = new Map(before.rooms.map((room) => [room.teamId, room]));
    const slide = (a: Box, b: Box, t: number): Box => ({ x: mix(a.x, b.x, t), y: mix(a.y, b.y, t), w: mix(a.w, b.w, t), h: mix(a.h, b.h, t) });
    animate('layout', 380, (t) => {
      l.shownPlan =
        t === 1
          ? plan
          : {
              ...plan,
              w: mix(before.w, plan.w, t),
              h: mix(before.h, plan.h, t),
              bow: mix(before.bow, plan.bow, t),
              body: slide(before.body, plan.body, t),
              passage: plan.passage && before.passage ? slide(before.passage, plan.passage, t) : plan.passage,
              rooms: plan.rooms.map((room): Room => {
                const from = old.get(room.teamId);
                return from ? { ...room, ...slide(from, room, t) } : room;
              })
            };
    });
  }, [plan, tree]);

  // When only the space changed, a fitted drawing stays fitted.
  useLayoutEffect(() => {
    const l = live.current;
    if (l.fitted && (plan || tree) && size.w) {
      l.view = fitView();
      draw();
    }
  }, [size]);

  // Lights: going dark, changing who is lit, and coming back.
  useEffect(() => {
    const l = live.current;
    const on = Boolean(way?.length || lit);
    if (on) {
      l.lit = lit ?? [];
      const same = l.way?.join() === way?.join();
      l.way = way;
      if (way && !same) {
        l.drawn = 0;
        animate('way', 260 + 320 * way.length, (t) => (l.drawn = t));
      }
    }
    const from = l.dark;
    if (from !== (on ? 1 : 0))
      animate('dark', 280, (t) => (l.dark = mix(from, on ? 1 : 0, t)), () => {
        if (!on) {
          l.lit = [];
          l.way = undefined;
        }
      });
    draw();
  }, [lit, way]);

  useEffect(() => {
    const l = live.current;
    const from = l.sheet;
    const to = moved ? 1 : 0;
    if (from !== to) animate('sheet', 300, (t) => (l.sheet = mix(from, to, t)));
    draw();
  }, [moved]);

  useEffect(draw, [chart, chosen, chosenTeam, canMove]);

  const zoomAt = (by: number, cx: number, cy: number, ms: number) => {
    const { view } = live.current;
    // No further out than the whole plan, where every room still has its name.
    const min = fitView().k;
    const k = Math.max(min, Math.min(3.2, view.k * by));
    const to = { k, x: cx - ((cx - view.x) / view.k) * k, y: cy - ((cy - view.y) / view.k) * k };
    live.current.fitted = false;
    if (ms) go(to, ms);
    else {
      live.current.tweens.delete('view');
      live.current.view = to;
      draw();
    }
  };
  const spotBox = (id: string): Box | null => {
    const l = live.current;
    const now = latest.current;
    if (now.mode === 'tree' && now.tree) {
      const node = now.tree.nodes.find((item) => item.id === id);
      return node ? nodeBox(node, l.view) : null;
    }
    return l.placed.get(id) ?? null;
  };
  const show = (id: string) => {
    const l = live.current;
    const now = latest.current;
    const { w, h } = now.size;
    const room = now.plan?.rooms.find((item) => item.teamId === id);
    if (room && now.mode === 'plan') {
      const k = Math.max(fitView().k, Math.min((w * 0.86) / room.w, (h * 0.86) / room.h, 2.4));
      l.fitted = false;
      return go({ k, x: w / 2 - (room.x + room.w / 2) * k, y: h / 2 - (room.y + room.h / 2) * k });
    }
    const b = spotBox(id);
    if (!b) return;
    const k = Math.max(l.view.k, now.mode === 'tree' ? 0.95 : w < 500 ? 1.25 : 1.35);
    const wx = (b.x + b.w / 2 - l.view.x) / l.view.k;
    const wy = (b.y + b.h / 2 - l.view.y) / l.view.k;
    l.fitted = false;
    go({ k, x: w / 2 - wx * k, y: h / 2 - wy * k });
  };
  /** Brings several people into view together. */
  const frameAll = (ids: string[]) => {
    const { plan, tree, mode, size } = latest.current;
    const drawing = mode === 'tree' ? tree : plan;
    const to = drawing && frame(drawing, ids, size.w, size.h, (mode === 'plan' && plan ? fitPlan(plan, size.w, size.h).k : fitView().k) * 0.8);
    if (!to) return;
    live.current.fitted = false;
    go(to);
  };
  const fit = () => {
    live.current.fitted = true;
    go(fitView());
  };
  // Where a panel leaves too little for the whole plan, the plan comes closer
  // to whoever the panel is about, and steps back when it closes.
  const about = (way?.length ? way : lit?.length ? lit : chosen ? [chosen] : []).join(',');
  const framed = useRef(false);
  useEffect(() => {
    if (!size.w) return;
    const tight = Boolean(plan) && fitView().k > fitPlan(plan!, size.w, size.h, marginFor(size.w)).k * 1.001;
    if (about && (size.w < 700 || tight)) {
      frameAll(about.split(','));
      framed.current = true;
    } else if (framed.current) {
      fit();
      framed.current = false;
    }
  }, [about, size, ready]);

  useImperativeHandle(handle, () => ({
    zoom: (by) => zoomAt(by, size.w / 2, size.h / 2, 260),
    fit,
    show,
    focus: () => box.current?.focus({ preventScroll: true })
  }));

  // What lies under a point.
  const roomAt = (x: number, y: number): Room | undefined =>
    live.current.shownPlan?.rooms.find((room) => {
      const b = toScreen(room, live.current.view);
      return x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h;
    });
  const spotAt = (x: number, y: number): string => {
    const now = latest.current;
    const l = live.current;
    if (now.mode === 'tree' && now.tree) {
      const node = now.tree.nodes.find((item) => {
        const b = nodeBox(item, l.view);
        return x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h;
      });
      return node?.id ?? '';
    }
    let best = '';
    let near = Infinity;
    for (const place of l.placed.values()) {
      if (x < place.x - 2 || x > place.x + place.w + 2 || y < place.y - 2 || y > place.y + place.h + 2) continue;
      const [cx, cy] = faceCenter(place);
      const d = Math.hypot(cx - x, cy - y);
      if (d < near) [best, near] = [place.spot.id, d];
    }
    return best;
  };

  const point = (event: { clientX: number; clientY: number }) => {
    const rect = canvas.current!.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };

  const onPointerDown = (event: React.PointerEvent) => {
    if (event.button > 0) return;
    const l = live.current;
    const at = point(event);
    l.pointers.set(String(event.pointerId), at);
    const touch = event.pointerType !== 'mouse';
    if (l.pointers.size === 2) {
      window.clearTimeout(l.press);
      const [a, b] = [...l.pointers.values()] as [typeof at, typeof at];
      l.drag = { kind: 'pinch', distance: Math.hypot(a.x - b.x, a.y - b.y), view: { ...l.view }, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 };
      return;
    }
    canvas.current!.setPointerCapture(event.pointerId);
    const id = spotAt(at.x, at.y);
    const room = roomAt(at.x, at.y);
    const movable = canMove && mode === 'plan' && !l.dark;
    const pan: Drag = { kind: 'pan', ...at, view: { ...l.view }, far: false };
    let lift: Drag | null = null;
    if (movable && id) lift = { kind: 'person', id, ...at, nowX: at.x, nowY: at.y, lifted: false, touch, target: '' };
    else if (movable && room) {
      const b = toScreen(room, l.view);
      if (at.y < b.y + 12 * l.view.k + plate(room, b.w, b.h, l.view.k).h) lift = { kind: 'team', id: room.teamId, ...at, nowX: at.x, nowY: at.y, lifted: false, touch, target: '' };
    }
    // A finger pans at once and lifts after a short hold. A mouse lifts at once.
    l.drag = lift && !touch ? lift : pan;
    if (lift && touch)
      l.press = window.setTimeout(() => {
        if (l.drag?.kind === 'pan' && l.drag.far) return;
        l.drag = { ...lift, lifted: true } as Drag;
        navigator.vibrate?.(12);
        draw();
      }, 380);
  };

  const onPointerMove = (event: React.PointerEvent) => {
    const l = live.current;
    const at = point(event);
    if (l.pointers.has(String(event.pointerId))) l.pointers.set(String(event.pointerId), at);
    const { drag } = l;
    if (!drag) {
      if (event.pointerType !== 'mouse') return;
      const id = spotAt(at.x, at.y);
      const cursor = id || roomAt(at.x, at.y) ? 'pointer' : 'grab';
      canvas.current!.style.cursor = cursor;
      if (id !== l.hover) {
        l.hover = id;
        const { nameOf, titleOf } = indexOf(latest.current.chart);
        canvas.current!.title = id ? `${nameOf(id)}, ${titleOf(id)}` : '';
        draw();
      }
      return;
    }
    if (drag.kind === 'pinch') {
      if (l.pointers.size < 2) return;
      const [a, b] = [...l.pointers.values()] as [typeof at, typeof at];
      const k = Math.max(fitView().k, Math.min(3.2, (drag.view.k * Math.hypot(a.x - b.x, a.y - b.y)) / drag.distance));
      const cx = (a.x + b.x) / 2;
      const cy = (a.y + b.y) / 2;
      l.view = { k, x: cx - ((drag.cx - drag.view.x) / drag.view.k) * k, y: cy - ((drag.cy - drag.view.y) / drag.view.k) * k };
      l.fitted = false;
      return draw();
    }
    const dx = at.x - drag.x;
    const dy = at.y - drag.y;
    if (drag.kind === 'pan') {
      if (!drag.far && Math.hypot(dx, dy) < 6) return;
      if (!drag.far) window.clearTimeout(l.press);
      drag.far = true;
      l.tweens.delete('view');
      l.fitted = false;
      l.view = { ...drag.view, x: drag.view.x + dx, y: drag.view.y + dy };
      canvas.current!.style.cursor = 'grabbing';
      return draw();
    }
    if (!drag.lifted && Math.hypot(dx, dy) < 6) return;
    drag.lifted = true;
    drag.nowX = at.x;
    drag.nowY = at.y;
    const room = roomAt(at.x, at.y);
    const index = indexOf(latest.current.chart);
    const from = drag.kind === 'person' ? index.teamOf(drag.id)?.id : drag.id;
    const inside = drag.kind === 'team' && room ? index.teamsBelow(drag.id).includes(room.teamId) : false;
    drag.target = room && room.teamId !== from && !inside ? room.teamId : '';
    // Near an edge, the plan follows the hand.
    const edge = 36;
    const { w, h } = latest.current.size;
    const push = { x: at.x < edge ? 9 : at.x > w - edge ? -9 : 0, y: at.y < edge ? 9 : at.y > h - edge ? -9 : 0 };
    if ((push.x || push.y) && !l.fitted) l.view = { ...l.view, x: l.view.x + push.x, y: l.view.y + push.y };
    draw();
  };

  const onPointerUp = (event: React.PointerEvent) => {
    const l = live.current;
    const at = point(event);
    const { drag } = l;
    l.pointers.delete(String(event.pointerId));
    window.clearTimeout(l.press);
    l.drag = null;
    canvas.current!.style.cursor = '';
    if (!drag || event.type === 'pointercancel' || drag.kind === 'pinch') return draw();
    if (drag.kind !== 'pan' && drag.lifted) {
      if (drag.target) (drag.kind === 'person' ? props.onDrop : props.onDropTeam)(drag.id, drag.target);
      return draw();
    }
    if (drag.kind === 'pan' && drag.far) return;
    const id = spotAt(at.x, at.y);
    const room = roomAt(at.x, at.y);
    if (id) {
      props.onPick(id);
      // From far away a tap also comes closer, so the name can be read.
      const b = spotBox(id);
      if (b && mode === 'plan' && b.w < 46) show(id);
    } else if (room) {
      props.onPickTeam(room.teamId);
      show(room.teamId);
    } else props.onNothing();
    draw();
  };

  // React adds wheel listeners as passive, and zooming must stop the page.
  useEffect(() => {
    const element = canvas.current!;
    const onWheel = (event: WheelEvent) => {
      const zoom = event.ctrlKey || event.metaKey;
      if (embedded && !zoom) return;
      event.preventDefault();
      const { x, y } = point(event);
      // A mouse wheel sends big even steps; a trackpad sends small ones.
      const mouse = !zoom && event.deltaX === 0 && Math.abs(event.deltaY) >= 80 && Number.isInteger(event.deltaY);
      if (zoom || mouse) return zoomAt(Math.exp(-event.deltaY * (mouse ? 0.0022 : 0.011)), x, y, 0);
      const l = live.current;
      l.tweens.delete('view');
      l.fitted = false;
      l.view = { ...l.view, x: l.view.x - event.deltaX, y: l.view.y - event.deltaY };
      draw();
    };
    // Once someone is lifted with a finger, the page must hold still.
    const onTouch = (event: TouchEvent) => {
      const { drag } = live.current;
      if (drag && (drag.kind === 'pinch' || (drag.kind !== 'pan' && drag.lifted))) event.preventDefault();
    };
    element.addEventListener('wheel', onWheel, { passive: false });
    element.addEventListener('touchmove', onTouch, { passive: false });
    return () => {
      element.removeEventListener('wheel', onWheel);
      element.removeEventListener('touchmove', onTouch);
    };
  }, [embedded]);

  const everyone = (): { id: string; x: number; y: number }[] => {
    const now = latest.current;
    if (now.mode === 'tree' && now.tree) return now.tree.nodes.map((node) => ({ id: node.id, x: node.x + 100, y: node.y + 30 }));
    return (now.plan?.rooms ?? []).flatMap((room) =>
      room.spots
        .filter((spot) => spot.kind === 'person' || spot.kind === 'job')
        .map((spot) => {
          const place = live.current.placed.get(spot.id);
          const { view } = live.current;
          return place
            ? { id: spot.id, x: (place.x + place.w / 2 - view.x) / view.k, y: (place.y + place.h / 2 - view.y) / view.k }
            : { id: spot.id, x: room.x + room.w / 2, y: room.y + room.h / 2 };
        })
    );
  };
  const keep = (id: string) => {
    const b = spotBox(id);
    const { w, h } = latest.current.size;
    if (!b || b.w < 46 || b.x < 20 || b.y < 20 || b.x + b.w > w - 20 || b.y + b.h > h - 20) show(id);
  };
  const say = (id: string) => {
    const index = indexOf(latest.current.chart);
    setSpoken(`${index.nameOf(id)}, ${index.titleOf(id)}, ${index.teamOf(id)?.name ?? ''}. ${index.reportsOf(id).length ? `${index.reportsOf(id).length} direct reports.` : ''}`);
  };
  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const { key } = event;
    const done = () => {
      event.preventDefault();
      event.stopPropagation();
    };
    if (key === '+' || key === '=') return done(), zoomAt(1.4, size.w / 2, size.h / 2, 200);
    if (key === '-') return done(), zoomAt(1 / 1.4, size.w / 2, size.h / 2, 200);
    if (key === '0') return done(), fit();
    if (key.startsWith('Arrow')) {
      done();
      const all = everyone();
      const from = all.find((item) => item.id === latest.current.chosen);
      const next = from
        ? nearest(all, from, key)
        : (all.find((item) => item.id === indexOf(latest.current.chart).roots[0]) ?? all[0]);
      if (next) {
        props.onPick(next.id);
        say(next.id);
        keep(next.id);
      }
      return;
    }
    if (props.onKey?.(key, latest.current.chosen ?? '')) done();
  };

  return (
    <div
      ref={box}
      tabIndex={0}
      role='application'
      aria-roledescription={mode === 'plan' ? 'deck plan' : 'tree'}
      aria-label={props.label}
      aria-describedby='chart-keys'
      onKeyDown={onKeyDown}
      className='relative size-full overflow-hidden focus-visible:-outline-offset-4'
    >
      <canvas
        ref={canvas}
        className='absolute inset-0 size-full select-none'
        style={{ touchAction: embedded ? 'pan-y' : 'none', opacity: ready ? 1 : 0, WebkitTouchCallout: 'none' }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onPointerLeave={() => {
          if (live.current.hover && !live.current.drag) {
            live.current.hover = '';
            draw();
          }
        }}
        onContextMenu={(event) => event.preventDefault()}
      />
      {!ready ? props.children : null}
      <p id='chart-keys' className='sr-only'>
        Use the arrow keys to go from person to person, Enter to open a page, plus and minus to zoom, 0 to see everything, T to switch between the plan and the tree, and M to move
        someone on a what-if sheet. The List view holds the same people and actions as a plain list.
      </p>
      <p role='status' className='sr-only'>
        {spoken}
      </p>
    </div>
  );
}

/** The closest neighbor in the direction of an arrow key. */
function nearest(all: { id: string; x: number; y: number }[], from: { id: string; x: number; y: number }, key: string) {
  const [dx, dy] = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[key] ?? [0, 0];
  let best: (typeof all)[number] | undefined;
  let least = Infinity;
  for (const item of all) {
    if (item.id === from.id) continue;
    const along = (item.x - from.x) * dx + (item.y - from.y) * dy;
    if (along <= 4) continue;
    const across = Math.abs((item.x - from.x) * dy) + Math.abs((item.y - from.y) * dx);
    const cost = along + across * 2.4;
    if (cost < least) [best, least] = [item, cost];
  }
  return best;
}
