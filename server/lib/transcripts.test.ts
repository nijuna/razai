import { afterEach, describe, expect, it, vi } from 'vitest';

const fetchTranscript = vi.fn();
vi.mock('youtube-transcript', () => ({ YoutubeTranscript: { fetchTranscript: (...a: unknown[]) => fetchTranscript(...a) } }));

const { libraryTranscripts } = await import('./transcripts.js');
const { ApiFailure } = await import('./errors.js');

afterEach(() => fetchTranscript.mockReset());

describe('libraryTranscripts', () => {
  it('asks for English first through the YouTube-only fetch', async () => {
    fetchTranscript.mockResolvedValueOnce([{ text: 'Welcome', offset: 0, duration: 2.5, lang: 'en' }]);
    expect(await libraryTranscripts('dQw4w9WgXcQ')).toEqual({ lang: 'en', segments: [{ startSec: 0, text: 'Welcome' }] });
    const [id, config] = fetchTranscript.mock.calls[0]!;
    expect(id).toBe('dQw4w9WgXcQ');
    expect(config).toMatchObject({ lang: 'en' });
    expect(typeof (config as { fetch: unknown }).fetch).toBe('function');
  });

  it('falls back to the default track when English is unavailable', async () => {
    fetchTranscript.mockRejectedValueOnce(new Error('no en')).mockResolvedValueOnce([{ text: 'Hola', offset: 1500, duration: 3000, lang: 'es' }]);
    expect(await libraryTranscripts('dQw4w9WgXcQ')).toEqual({ lang: 'es', segments: [{ startSec: 1.5, text: 'Hola' }] });
    expect(fetchTranscript.mock.calls[1]![1]).not.toHaveProperty('lang');
  });

  it('fails with YOUTUBE_TRANSCRIPT_UNAVAILABLE when no track loads or the track is empty', async () => {
    fetchTranscript.mockRejectedValue(new Error('disabled'));
    await expect(libraryTranscripts('dQw4w9WgXcQ')).rejects.toMatchObject({ code: 'YOUTUBE_TRANSCRIPT_UNAVAILABLE' });
    fetchTranscript.mockReset().mockResolvedValue([{ text: '   ', offset: 0, duration: 1 }]);
    const err = await libraryTranscripts('dQw4w9WgXcQ').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiFailure);
    expect((err as InstanceType<typeof ApiFailure>).code).toBe('YOUTUBE_TRANSCRIPT_UNAVAILABLE');
  });
});
