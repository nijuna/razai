/**
 * SSRF guard (design §7.2, architecture.md §2). Every server-side fetch of a
 * user-supplied URL goes through `validateUrl` and `resolvePublicAddress`.
 */
import { lookup as dnsLookup } from 'node:dns/promises';
import net from 'node:net';
import ipaddr from 'ipaddr.js';
import { ApiFailure } from './errors.js';

/** Explicit block list (in addition to anything ipaddr.js does not classify as unicast). */
const BLOCKED_V4: [string, number][] = [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
  ['255.255.255.255', 32],
];
const BLOCKED_V6: [string, number][] = [
  ['::', 128],
  ['::1', 128],
  ['fc00::', 7],
  ['fe80::', 10],
  ['fec0::', 10],
  ['ff00::', 8],
  ['100::', 64],
  ['2001:db8::', 32],
];
const V4_RANGES = BLOCKED_V4.map(([a, p]) => [ipaddr.IPv4.parse(a), p] as const);
const V6_RANGES = BLOCKED_V6.map(([a, p]) => [ipaddr.IPv6.parse(a), p] as const);
const NAT64 = ipaddr.IPv6.parse('64:ff9b::');
const NAT64_LOCAL = ipaddr.IPv6.parse('64:ff9b:1::');
const SIX_TO_FOUR = ipaddr.IPv6.parse('2002::');
const TEREDO = ipaddr.IPv6.parse('2001::');

function blockedV4(a: ipaddr.IPv4): boolean {
  return a.range() !== 'unicast' || V4_RANGES.some(([r, p]) => a.match(r, p));
}

/** True when an IP address must never be contacted. Invalid input is blocked. */
export function isBlockedAddress(ip: string): boolean {
  const raw = ip.replace(/^\[|\]$/g, '').replace(/%.*$/, '');
  if (!ipaddr.isValid(raw)) return true;
  const addr = ipaddr.parse(raw);
  if (addr.kind() === 'ipv4') return blockedV4(addr as ipaddr.IPv4);
  const v6 = addr as ipaddr.IPv6;
  // Unwrap IPv6 forms that embed an IPv4 address and check the IPv4 part.
  if (v6.isIPv4MappedAddress()) return blockedV4(v6.toIPv4Address());
  const bytes = v6.toByteArray();
  const embedded = (offset: number) => new ipaddr.IPv4(bytes.slice(offset, offset + 4));
  if (v6.match(NAT64, 96)) return blockedV4(embedded(12));
  if (v6.match(NAT64_LOCAL, 48)) return true;
  if (v6.match(SIX_TO_FOUR, 16)) return blockedV4(embedded(2));
  if (v6.match(TEREDO, 32)) return true;
  // IPv4-compatible (deprecated) ::a.b.c.d
  if (bytes.slice(0, 12).every((b) => b === 0)) return true;
  if (V6_RANGES.some(([r, p]) => v6.match(r, p))) return true;
  return v6.range() !== 'unicast';
}

const BLOCKED_HOST_SUFFIXES = ['.localhost', '.local', '.internal', '.home.arpa', '.lan', '.intranet', '.corp'];

/**
 * Syntactic checks. The WHATWG URL parser already normalises decimal, octal,
 * hex, and shortened IPv4 literals (e.g. `2130706433`, `0x7f.1`) to dotted form,
 * and converts IDNs to punycode.
 */
export function validateUrl(raw: string): URL {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    throw new ApiFailure('INVALID_INPUT', 'Enter a complete http or https address.');
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new ApiFailure('URL_BLOCKED');
  if (u.username || u.password) throw new ApiFailure('URL_BLOCKED');
  if (u.port && u.port !== '80' && u.port !== '443') throw new ApiFailure('URL_BLOCKED');
  const host = u.hostname.toLowerCase().replace(/\.+$/, '');
  if (!host || host === 'localhost' || BLOCKED_HOST_SUFFIXES.some((s) => host.endsWith(s))) throw new ApiFailure('URL_BLOCKED');
  const literal = host.replace(/^\[|\]$/g, '');
  if (net.isIP(literal) && isBlockedAddress(literal)) throw new ApiFailure('URL_BLOCKED');
  // Single-label names (e.g. "intranet") only resolve on private networks.
  if (!net.isIP(literal) && !host.includes('.')) throw new ApiFailure('URL_BLOCKED');
  return u;
}

export interface ResolvedAddress {
  address: string;
  family: 4 | 6;
}

export type LookupAll = (hostname: string) => Promise<ResolvedAddress[]>;

export const systemLookup: LookupAll = async (hostname) =>
  (await dnsLookup(hostname, { all: true, verbatim: true })).map((a) => ({ address: a.address, family: a.family === 6 ? 6 : 4 }));

/**
 * Resolve a hostname and reject it if ANY resolved address is non-public, so
 * a name cannot mix a public and a private record to slip through.
 */
export async function resolvePublicAddress(url: URL, lookup: LookupAll = systemLookup): Promise<ResolvedAddress> {
  const host = url.hostname.replace(/^\[|\]$/g, '').replace(/\.+$/, '');
  const family = net.isIP(host);
  if (family) {
    if (isBlockedAddress(host)) throw new ApiFailure('URL_BLOCKED');
    return { address: host, family: family === 6 ? 6 : 4 };
  }
  let addresses: ResolvedAddress[];
  try {
    addresses = await lookup(host);
  } catch {
    throw new ApiFailure('FETCH_FAILED', 'The address could not be resolved.');
  }
  if (addresses.length === 0) throw new ApiFailure('FETCH_FAILED', 'The address could not be resolved.');
  if (addresses.some((a) => isBlockedAddress(a.address))) throw new ApiFailure('URL_BLOCKED');
  return addresses[0]!;
}
