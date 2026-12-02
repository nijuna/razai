/**
 * Only http(s) URLs become link targets. Stored URLs normally come from the
 * server (already validated), but a JSON backup import could contain anything.
 */
export function safeHref(url: string | undefined | null): string | undefined {
  if (!url) return undefined;
  try {
    const u = new URL(url.trim());
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : undefined;
  } catch {
    return undefined;
  }
}
