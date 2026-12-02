import { useEffect, useRef } from 'react';
import type { Source, SourceSegment } from '@core/types';
import { Badge, cn } from '@ui/index';
import { embedUrl, locatorLabel, SOURCE_KIND_LABEL } from './locators';
import { safeHref } from '@features/common/safeUrl';

export interface ReaderTarget {
  sourceId: string;
  segmentIdx: number;
  /** Changes on every jump so the same target can be re-selected. */
  nonce: number;
}

interface Props {
  source: Source;
  segments: SourceSegment[];
  target: ReaderTarget | null;
  onSelectSegment?: (idx: number) => void;
}

/** Source text with locators. Jumps seek the embedded video when there is one, and always highlight the segment. */
export function SourceReader({ source, segments, target, onSelectSegment }: Props) {
  const refs = useRef<(HTMLLIElement | null)[]>([]);
  const active = target?.sourceId === source.id ? target.segmentIdx : -1;
  useEffect(() => {
    if (active >= 0) refs.current[active]?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
  }, [active, target?.nonce]);
  const seg = active >= 0 ? segments[active] : undefined;
  const start = seg?.locator.kind === 'time' ? seg.locator.startSec : 0;
  const embed = source.kind === 'youtube' ? embedUrl(source, start) : null;

  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-wrap items-center gap-2">
        <Badge>{SOURCE_KIND_LABEL[source.kind]}</Badge>
        <h2 className="text-2xl">{source.title}</h2>
        {source.url &&
          (safeHref(source.url) ? (
            <a href={safeHref(source.url)} target="_blank" rel="noopener noreferrer" className="truncate font-mono text-xs text-muted underline">
              {source.url}
            </a>
          ) : (
            <span className="truncate font-mono text-xs text-muted">{source.url}</span>
          ))}
      </header>
      {embed ? (
        <div className="aspect-video w-full max-w-2xl overflow-hidden rounded border border-line bg-black">
          <iframe
            key={`${embed}:${target?.nonce ?? 0}`}
            src={embed}
            title={`${source.title} (YouTube)`}
            className="h-full w-full"
            allow="autoplay; encrypted-media; picture-in-picture"
            referrerPolicy="strict-origin-when-cross-origin"
            sandbox="allow-scripts allow-same-origin allow-presentation"
            allowFullScreen
          />
        </div>
      ) : (
        source.kind === 'youtube' && (
          <p className="text-xs text-muted">No video is attached to this transcript. Citations highlight the transcript segment instead.</p>
        )
      )}
      <ol className="flex flex-col gap-1" aria-label={`${source.title} text`}>
        {segments.map((s, i) => (
          <li
            key={s.idx}
            ref={(el) => {
              refs.current[i] = el;
            }}
            aria-current={i === active ? 'true' : undefined}
            className={cn('grid grid-cols-[64px_1fr] gap-3 rounded px-2 py-1.5 transition-colors', i === active ? 'bg-gold-soft ring-1 ring-gold/50' : 'hover:bg-surface')}
          >
            <button
              type="button"
              className="text-left font-mono text-[11px] text-muted hover:text-gold"
              onClick={() => onSelectSegment?.(i)}
              aria-label={`Go to ${locatorLabel(s.locator)}`}
            >
              {locatorLabel(s.locator)}
            </button>
            <p className="text-sm leading-relaxed whitespace-pre-line text-ink">{s.text}</p>
          </li>
        ))}
      </ol>
    </div>
  );
}
