import type { HTMLAttributes } from 'react';
import { cn } from './cn';

export type BadgeTone = 'neutral' | 'gold' | 'light' | 'balanced' | 'high' | 'overload';

const tones: Record<BadgeTone, string> = {
  neutral: 'border-line text-muted',
  gold: 'border-gold/50 text-gold',
  light: 'border-band-light/50 text-band-light',
  balanced: 'border-band-balanced/50 text-band-balanced',
  high: 'border-band-high/50 text-band-high',
  overload: 'border-band-overload/60 text-band-overload',
};

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: BadgeTone;
  mono?: boolean;
}

export function Badge({ tone = 'neutral', mono, className, ...rest }: BadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-sm border px-1.5 py-0.5 text-[11px] leading-none tracking-wide uppercase',
        mono && 'font-mono normal-case tracking-normal',
        tones[tone],
        className,
      )}
      {...rest}
    />
  );
}
