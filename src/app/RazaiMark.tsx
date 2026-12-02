/**
 * Razai mark: a geometric fountain-pen nib with a breather hole and split ink
 * slit, drawn as one even-odd path so the cut-outs stay crisp at 20 px.
 * Shares `NIB_PATH` with `public/favicon.svg`. Decorative: hidden from assistive tech.
 */
export const NIB_PATH =
  // Nib body: top band, flaring shoulders, tapering to the point.
  'M9 2.5h6l.6 3.2c1.6 1.2 2.7 3 2.7 5.1 0 1.3-.4 2.4-1.1 3.4L12 22 6.8 14.2c-.7-1-1.1-2.1-1.1-3.4 0-2.1 1.1-3.9 2.7-5.1Z' +
  // Breather hole.
  'M12 8.6a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3Z' +
  // Ink slit, from below the breather to the point.
  'M11.55 12.4h.9L12 20.4Z';

export function RazaiMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true" focusable="false" fill="currentColor">
      <path d={NIB_PATH} fillRule="evenodd" clipRule="evenodd" />
    </svg>
  );
}
