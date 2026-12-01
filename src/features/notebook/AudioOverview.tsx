import { useEffect, useMemo, useRef, useState } from 'react';
import { Play, Square } from 'lucide-react';
import type { Source, SourceSegment, SyllabusTopic } from '@core/types';
import { buildBriefing, buildDialogue, type ScriptLine } from '@core/recall';
import type { Corpus } from '@data/corpus';
import { Button, Card, ErrorBanner, Tabs, cn } from '@ui/index';
import { keyTermsFor } from './BlurtingLab';

type Format = 'briefing' | 'dialogue';

/** Available Web Speech voices, English first. Empty when the browser has none (C14). */
function useVoices(): { supported: boolean; voices: SpeechSynthesisVoice[]; ready: boolean } {
  const supported = typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [ready, setReady] = useState(!supported);
  useEffect(() => {
    if (!supported) return;
    const load = () => {
      const all = window.speechSynthesis.getVoices();
      const en = all.filter((v) => v.lang.toLowerCase().startsWith('en'));
      setVoices(en.length ? en : all);
      setReady(true);
    };
    load();
    window.speechSynthesis.addEventListener?.('voiceschanged', load);
    // Some browsers never fire voiceschanged when there are no voices.
    const t = setTimeout(() => setReady(true), 1500);
    return () => {
      window.speechSynthesis.removeEventListener?.('voiceschanged', load);
      clearTimeout(t);
    };
  }, [supported]);
  return { supported, voices, ready };
}

export function AudioOverview({ source, segments, topics, corpus }: { source: Source; segments: SourceSegment[]; topics: SyllabusTopic[]; corpus: Corpus }) {
  const [format, setFormat] = useState<Format>('briefing');
  const [current, setCurrent] = useState(-1);
  const playing = current >= 0;
  const { supported, voices, ready } = useVoices();
  const cancelled = useRef(false);
  const terms = useMemo(() => keyTermsFor(source, segments, topics, corpus), [source, segments, topics, corpus]);
  const passages = useMemo(() => segments.map((s) => s.text), [segments]);
  const script: ScriptLine[] = useMemo(
    () => (format === 'briefing' ? buildBriefing(source.title, passages, terms) : buildDialogue(source.title, passages, terms)),
    [format, source.title, passages, terms],
  );
  const canSpeak = supported && voices.length > 0;
  const twoVoices = voices.length >= 2;

  useEffect(
    () => () => {
      cancelled.current = true;
      if (supported) window.speechSynthesis.cancel();
    },
    [supported],
  );

  const voiceFor = (line: ScriptLine) => (line.speaker === 'Student' && twoVoices ? voices[1] : voices[0]);
  const play = (from = 0) => {
    if (!canSpeak) return;
    cancelled.current = false;
    window.speechSynthesis.cancel();
    const speak = (i: number) => {
      if (cancelled.current || i >= script.length) return setCurrent(-1);
      const line = script[i]!;
      const u = new SpeechSynthesisUtterance(twoVoices || format === 'briefing' ? line.text : `${line.speaker}: ${line.text}`);
      const v = voiceFor(line);
      if (v) u.voice = v;
      u.rate = 1;
      u.onend = () => speak(i + 1);
      u.onerror = () => setCurrent(-1);
      setCurrent(i);
      window.speechSynthesis.speak(u);
    };
    speak(from);
  };
  const stop = () => {
    cancelled.current = true;
    window.speechSynthesis.cancel();
    setCurrent(-1);
  };

  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs<Format>
          items={[
            { key: 'briefing', label: 'Study briefing' },
            { key: 'dialogue', label: 'Two-voice dialogue' },
          ]}
          value={format}
          onChange={(f) => (stop(), setFormat(f))}
          label="Audio format"
          className="border-b-0"
        />
        {canSpeak &&
          (playing ? (
            <Button icon={<Square size={14} />} onClick={stop}>
              Stop
            </Button>
          ) : (
            <Button variant="primary" icon={<Play size={14} />} onClick={() => play(0)}>
              Play
            </Button>
          ))}
      </div>
      {ready && !canSpeak && (
        <ErrorBanner tone="info">
          {supported ? 'No speech voices are available in this browser.' : 'This browser does not support speech synthesis.'} The script is shown as text below.
        </ErrorBanner>
      )}
      {canSpeak && format === 'dialogue' && !twoVoices && (
        <p className="text-xs text-muted">Only one voice is available, so speaker names are read aloud.</p>
      )}
      <Card title={format === 'briefing' ? 'Briefing script' : 'Dialogue script'} meta={`Generated from ${source.title} without an API key.`}>
        <ol className="flex flex-col gap-2" aria-label="Script">
          {script.map((l, i) => (
            <li key={i} aria-current={i === current ? 'true' : undefined} className={cn('rounded px-2 py-1 text-sm', i === current && 'bg-gold-soft')}>
              <span className={cn('mr-2 font-mono text-[11px] uppercase', l.speaker === 'Student' ? 'text-[#7FA6A0]' : 'text-gold')}>{l.speaker}</span>
              <span className="text-ink">{l.text}</span>
              {canSpeak && !playing && (
                <button type="button" className="ml-2 text-[11px] text-muted hover:text-ink" onClick={() => play(i)} aria-label={`Play from line ${i + 1}`}>
                  ▶
                </button>
              )}
            </li>
          ))}
        </ol>
      </Card>
    </div>
  );
}
