import dns from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import { isPrivateOrRestrictedIp, isSafePublicUrl } from './security';

/**
 * Outbound HTTP for URLs that users or OpenStreetMap can choose (websites we
 * audit or probe). Checking the URL text is not enough: a public-looking name
 * can resolve to 127.0.0.1, or a public site can redirect to an internal
 * address. These agents check the address actually connected to, on every
 * request and every redirect hop.
 */

type LookupCallback = (err: NodeJS.ErrnoException | null, address?: string | dns.LookupAddress[], family?: number) => void;

/** dns.lookup that refuses to hand back a private, loopback or metadata address. */
export function safeLookup(hostname: string, options: dns.LookupOptions | number | LookupCallback, callback?: LookupCallback): void {
  const cb = (typeof options === 'function' ? options : callback) as LookupCallback;
  const opts: dns.LookupOptions = typeof options === 'object' && options !== null ? options : typeof options === 'number' ? { family: options } : {};

  dns.lookup(hostname, { ...opts, all: true }, (err, addresses) => {
    if (err) return cb(err);
    const list = addresses as dns.LookupAddress[];
    const blocked = list.find((a) => isPrivateOrRestrictedIp(a.address));
    if (blocked || list.length === 0) {
      const e = new Error(`Blocked: ${hostname} resolves to a private or reserved address`) as NodeJS.ErrnoException;
      e.code = 'EBLOCKEDADDRESS';
      return cb(e);
    }
    if (opts.all) return cb(null, list);
    return cb(null, list[0].address, list[0].family);
  });
}

export const safeHttpAgent = new http.Agent({ lookup: safeLookup as never });
export const safeHttpsAgent = new https.Agent({ lookup: safeLookup as never });

/**
 * Spread into any axios config that fetches a user- or map-supplied URL.
 * - the agents check every resolved address (DNS names, including rebinding)
 * - beforeRedirect checks each redirect target's URL (covers IP literals,
 *   which never go through a DNS lookup)
 */
export const safeAxiosOptions = {
  httpAgent: safeHttpAgent,
  httpsAgent: safeHttpsAgent,
  proxy: false as const,
  beforeRedirect: (options: Record<string, any>) => {
    const target = options.href || `${options.protocol}//${options.hostname}${options.port ? `:${options.port}` : ''}${options.path || ''}`;
    if (!isSafePublicUrl(String(target))) {
      throw new Error('Blocked: redirect to a private or reserved address');
    }
  },
};
