/** The few drawn marks that controls need. Exact lines, like the plan. */
const mark = (d: string) =>
  function Mark({ className = 'size-5' }: { className?: string }) {
    return (
      <svg viewBox='0 0 20 20' className={className} aria-hidden='true' fill='none' stroke='currentColor' strokeWidth='2'>
        <path d={d} />
      </svg>
    );
  };

export const Close = mark('M4 4l12 12M16 4L4 16');
export const Plus = mark('M10 3v14M3 10h14');
export const Minus = mark('M3 10h14');
export const Fit = mark('M3 7V3h4M13 3h4v4M17 13v4h-4M7 17H3v-4');
export const Menu = mark('M2 5h16M2 10h16M2 15h16');
export const Arrow = mark('M3 10h13M11 4l6 6-6 6');
