import { describe, expect, it } from 'vitest';
import { ApiFailure } from './errors.js';
import { isBlockedAddress, resolvePublicAddress, validateUrl, type LookupAll } from './ssrf.js';

const code = (fn: () => unknown): string | null => {
  try {
    fn();
    return null;
  } catch (e) {
    return e instanceof ApiFailure ? e.code : 'THREW';
  }
};

describe('SSRF: isBlockedAddress', () => {
  const blocked = [
    '127.0.0.1', '127.255.255.254', '0.0.0.0', '0.1.2.3', '10.0.0.1', '10.255.255.255', '172.16.0.1', '172.31.255.255',
    '192.168.1.1', '169.254.169.254', '100.64.0.1', '100.127.255.255', '192.0.0.8', '198.18.0.1', '198.19.255.255',
    '224.0.0.1', '239.255.255.250', '240.0.0.1', '255.255.255.255', '192.0.2.10',
    '::', '::1', 'fc00::1', 'fd12:3456:789a::1', 'fe80::1', 'fe80::1%eth0', 'ff02::1',
    '::ffff:127.0.0.1', '::ffff:10.0.0.1', '::ffff:169.254.169.254', '::ffff:7f00:1',
    '64:ff9b::7f00:1', '64:ff9b::a00:1', '2002:7f00:1::1', '2002:c0a8:101::1', '2001:0:4136:e378::1', '::127.0.0.1',
    '[::1]', 'not-an-ip', '',
  ];
  const allowed = ['8.8.8.8', '1.1.1.1', '93.184.216.34', '172.15.255.255', '172.32.0.1', '100.63.255.255', '100.128.0.1', '2606:4700:4700::1111', '::ffff:8.8.8.8', '64:ff9b::808:808', '2002:808:808::1'];

  it.each(blocked)('blocks %s', (ip) => expect(isBlockedAddress(ip)).toBe(true));
  it.each(allowed)('allows %s', (ip) => expect(isBlockedAddress(ip)).toBe(false));

  it('covers at least 30 blocked inputs', () => expect(blocked.length).toBeGreaterThanOrEqual(30));
});

describe('SSRF: validateUrl', () => {
  const cases: [string, string | null][] = [
    ['https://example.com/article', null],
    ['http://example.com:80/a', null],
    ['https://example.com:443/a', null],
    ['https://bücher.example/x', null],
    ['ftp://example.com/file', 'URL_BLOCKED'],
    ['file:///etc/passwd', 'URL_BLOCKED'],
    ['gopher://example.com', 'URL_BLOCKED'],
    ['javascript:alert(1)', 'URL_BLOCKED'],
    ['data:text/html,hi', 'URL_BLOCKED'],
    ['http://localhost/', 'URL_BLOCKED'],
    ['http://LOCALHOST./', 'URL_BLOCKED'],
    ['http://api.localhost/', 'URL_BLOCKED'],
    ['http://printer.local/', 'URL_BLOCKED'],
    ['http://metadata.google.internal/', 'URL_BLOCKED'],
    ['http://intranet/', 'URL_BLOCKED'],
    ['http://127.0.0.1/', 'URL_BLOCKED'],
    ['http://127.1/', 'URL_BLOCKED'],
    ['http://2130706433/', 'URL_BLOCKED'], // decimal 127.0.0.1
    ['http://0x7f000001/', 'URL_BLOCKED'], // hex
    ['http://0177.0.0.1/', 'URL_BLOCKED'], // octal
    ['http://0x7f.0.0.1/', 'URL_BLOCKED'],
    ['http://017700000001/', 'URL_BLOCKED'],
    ['http://0/', 'URL_BLOCKED'],
    ['http://169.254.169.254/latest/meta-data/', 'URL_BLOCKED'],
    ['http://[::1]/', 'URL_BLOCKED'],
    ['http://[::ffff:127.0.0.1]/', 'URL_BLOCKED'],
    ['http://[fd00::1]/', 'URL_BLOCKED'],
    ['http://user:pass@example.com/', 'URL_BLOCKED'],
    ['http://example.com@127.0.0.1/', 'URL_BLOCKED'],
    ['http://example.com:8080/', 'URL_BLOCKED'],
    ['http://example.com:22/', 'URL_BLOCKED'],
    ['not a url', 'INVALID_INPUT'],
    ['//example.com/no-scheme', 'INVALID_INPUT'],
  ];
  it.each(cases)('%s → %s', (url, expected) => expect(code(() => validateUrl(url))).toBe(expected));

  it('normalises IDNs to punycode', () => {
    expect(validateUrl('https://bücher.example/x').hostname).toBe('xn--bcher-kva.example');
  });
});

describe('SSRF: resolvePublicAddress', () => {
  const dns =
    (table: Record<string, string[]>): LookupAll =>
    async (host) => {
      const a = table[host];
      if (!a) throw new Error('ENOTFOUND');
      return a.map((address) => ({ address, family: address.includes(':') ? 6 : 4 }));
    };
  const lookup = dns({
    'public.example': ['93.184.216.34'],
    'rebind.example': ['93.184.216.34', '127.0.0.1'],
    'v6private.example': ['fd00::5'],
    'mapped.example': ['::ffff:10.0.0.1'],
    'empty.example': [],
  });
  const resolve = async (host: string) => {
    try {
      return await resolvePublicAddress(new URL(`https://${host}/`), lookup);
    } catch (e) {
      return (e as ApiFailure).code;
    }
  };

  it('returns the vetted public address', async () => {
    expect(await resolve('public.example')).toEqual({ address: '93.184.216.34', family: 4 });
  });
  it('blocks a name if any of its addresses is private', async () => {
    expect(await resolve('rebind.example')).toBe('URL_BLOCKED');
    expect(await resolve('v6private.example')).toBe('URL_BLOCKED');
    expect(await resolve('mapped.example')).toBe('URL_BLOCKED');
  });
  it('reports unresolvable names as FETCH_FAILED', async () => {
    expect(await resolve('missing.example')).toBe('FETCH_FAILED');
    expect(await resolve('empty.example')).toBe('FETCH_FAILED');
  });
});

describe('SSRF audit (Task 28): additional bypass attempts', () => {
  const blocked: string[] = [
    'http://127.0.0.1./', // trailing dot
    'http://１２７.０.０.１/', // full-width digits (IDNA maps them to ASCII)
    'http://①②⑦.0.0.1/', // circled digits
    'http://0x7f.1/',
    'http://0177.0000.0000.0001/',
    'http://2852039166/', // 169.254.169.254 as one decimal number
    'http://[0:0:0:0:0:ffff:7f00:1]/',
    'http://[::ffff:a9fe:a9fe]/', // IPv4-mapped 169.254.169.254 in hex
    'https://[::]/',
    'http://127.0.0.1:443/',
    'http://localhost:80/',
    'http://foo.localhost./',
    'http://metadata.google.internal./',
    'http://instance-data/', // single-label (AWS metadata alias)
  ];
  it.each(blocked)('blocks %s', (url) => expect(code(() => validateUrl(url))).toBe('URL_BLOCKED'));

  it('parses tricky authority forms to the real host before checking', () => {
    expect(validateUrl('http://example.com#@127.0.0.1/').hostname).toBe('example.com');
    expect(validateUrl('http://example.com\\@127.0.0.1/').hostname).toBe('example.com');
    expect(validateUrl('HTTP://EX%61MPLE.COM/').hostname).toBe('example.com');
    expect(code(() => validateUrl('http://[fe80::1%25eth0]/'))).toBe('INVALID_INPUT');
  });

  it('blocks public-looking names that resolve to private addresses (wildcard DNS)', async () => {
    const lookup: LookupAll = async (h) => {
      const table: Record<string, string> = { '169.254.169.254.nip.io': '169.254.169.254', '10.0.0.1.sslip.io': '10.0.0.1', 'v6.example': '::ffff:127.0.0.1' };
      return table[h] ? [{ address: table[h]!, family: table[h]!.includes(':') ? 6 : 4 }] : [];
    };
    for (const host of ['169.254.169.254.nip.io', '10.0.0.1.sslip.io', 'v6.example']) {
      const u = validateUrl(`http://${host}/`); // allowed syntactically…
      await expect(resolvePublicAddress(u, lookup)).rejects.toMatchObject({ code: 'URL_BLOCKED' }); // …blocked after resolution
    }
  });
});
