import type { Room } from './plan-layout';
import { wrap } from './text';

export type Plate = { lines: string[]; size: number; face: 'display' | 'strong'; h: number };
const plates = new Map<string, Plate>();

export const doorSize = 34;
/** The smallest letters a room's name is drawn in. */
export const leastName = 7;

/** The name plate of a room at this zoom: the whole name, never cut or broken
 * inside a word. Empty when the room is too small for that, and `layoutPlan`
 * sees to it that no room is. */
export function plate(room: Pick<Room, 'name' | 'door'>, wide: number, high: number, k: number): Plate {
  // Rounded down, so that the same room always gets the same plate.
  const w = Math.floor(wide * 4) / 4;
  const h = Math.floor(high * 4) / 4;
  const key = `${room.name}|${room.door}|${w}|${h}|${Math.round(k * 500)}`;
  let out = plates.get(key);
  if (out) return out;
  out = { lines: [], size: 0, face: 'display', h: 0 };
  const big = Math.min(30, Math.max(11, 25 * k));
  // Clear of the right wall, or of a door in the top wall.
  const inner = w - 12 * k - (room.door === 'top' && doorSize * k >= 5 ? (doorSize + 14) * k + 4 : Math.min(12, Math.max(3, 12 * k)));
  const tries: [Plate['face'], number][] = [
    ['display', big], ['display', big * 0.88], ['display', big * 0.76], ['display', 10], ['display', 9],
    ['strong', 11.5], ['strong', 10.5], ['strong', 9.5], ['strong', 9], ['strong', 8.5], ['strong', 8], ['strong', 7.5], ['strong', leastName]
  ];
  for (const [face, size] of tries) {
    if ((face === 'display' && size < 9) || inner < 12) continue;
    const made = wrap(room.name, face, size, inner, size < 9 ? 4 : 3);
    const broken = made.lines.join(' ') !== room.name.trim().replace(/\s+/g, ' ');
    const tall = made.lines.length * size * 1.1;
    if (made.cut || broken || tall > h * 0.55) continue;
    out = { lines: made.lines, size, face, h: tall + Math.max(4, 10 * Math.min(1, k)) };
    break;
  }
  if (plates.size > 20000) plates.clear();
  plates.set(key, out);
  return out;
}
