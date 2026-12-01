import type { SegmentLocator, Source, SourceSegment } from '@core/types';
import { formatTimestamp } from '@core/search';
import { parseYoutubeVideoId } from '@shared/api';

export const sameLocator = (a: SegmentLocator, b: SegmentLocator): boolean => JSON.stringify(a) === JSON.stringify(b);

/** Index of the first segment at a locator (a chunk's locator is its first segment's). */
export function segmentIndexFor(segments: readonly SourceSegment[], locator: SegmentLocator): number {
  const i = segments.findIndex((s) => sameLocator(s.locator, locator));
  return i === -1 ? 0 : i;
}

export function locatorLabel(l: SegmentLocator): string {
  if (l.kind === 'time') return formatTimestamp(l.startSec);
  if (l.kind === 'page') return `p.${l.page}`;
  return l.heading ? `§ ${l.heading}` : '§';
}

export const SOURCE_KIND_LABEL: Record<Source['kind'], string> = { youtube: 'YouTube', pdf: 'PDF', web: 'Web', note: 'Note' };

/** Privacy-enhanced embed URL that starts at `startSec`, or null without a YouTube URL. */
export function embedUrl(source: Pick<Source, 'url'>, startSec = 0): string | null {
  const id = source.url ? parseYoutubeVideoId(source.url) : null;
  if (!id) return null;
  return `https://www.youtube-nocookie.com/embed/${id}?start=${Math.floor(startSec)}&rel=0&modestbranding=1${startSec > 0 ? '&autoplay=1' : ''}`;
}
