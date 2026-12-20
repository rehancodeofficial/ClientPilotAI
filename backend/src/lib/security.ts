import { URL } from 'url';
import net from 'net';

/**
 * Validates a target URL against Server-Side Request Forgery (SSRF).
 * Blocks:
 * - Localhost / loopback (127.0.0.0/8, ::1)
 * - Private RFC1918 IPv4 ranges (10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16)
 * - Link-local & Cloud metadata endpoints (169.254.0.0/16)
 * - Broadcast & Zero addresses (0.0.0.0, 255.255.255.255)
 * - Internal / private hostnames (.local, .internal, .lan, localhost)
 * - Non-HTTP/HTTPS protocols
 */
export function isSafePublicUrl(inputUrl: string): boolean {
  try {
    const parsed = new URL(inputUrl);

    // Only allow standard web protocols
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return false;
    }

    // URL keeps IPv6 hosts in brackets ("[::1]"); strip them so the IP check sees the address.
    const hostname = parsed.hostname.toLowerCase().trim().replace(/^\[|\]$/g, '');

    if (!hostname) {
      return false;
    }

    // Disallow localhost or loopback names
    if (
      hostname === 'localhost' ||
      hostname.endsWith('.localhost') ||
      hostname.endsWith('.local') ||
      hostname.endsWith('.internal') ||
      hostname.endsWith('.lan') ||
      hostname.endsWith('.corp') ||
      hostname.endsWith('.home')
    ) {
      return false;
    }

    // Check IP addresses directly
    if (net.isIP(hostname)) {
      if (isPrivateOrRestrictedIp(hostname)) {
        return false;
      }
    }

    return true;
  } catch {
    return false;
  }
}

const BLOCKED = new net.BlockList();
// IPv4
BLOCKED.addSubnet('0.0.0.0', 8, 'ipv4'); // "this" network
BLOCKED.addSubnet('10.0.0.0', 8, 'ipv4'); // private
BLOCKED.addSubnet('100.64.0.0', 10, 'ipv4'); // carrier-grade NAT
BLOCKED.addSubnet('127.0.0.0', 8, 'ipv4'); // loopback
BLOCKED.addSubnet('169.254.0.0', 16, 'ipv4'); // link-local, cloud metadata
BLOCKED.addSubnet('172.16.0.0', 12, 'ipv4'); // private
BLOCKED.addSubnet('192.0.0.0', 24, 'ipv4'); // IETF protocol assignments
BLOCKED.addSubnet('192.168.0.0', 16, 'ipv4'); // private
BLOCKED.addSubnet('198.18.0.0', 15, 'ipv4'); // benchmarking
BLOCKED.addSubnet('224.0.0.0', 3, 'ipv4'); // multicast + reserved + broadcast
// IPv6
BLOCKED.addAddress('::', 'ipv6'); // unspecified
BLOCKED.addAddress('::1', 'ipv6'); // loopback
BLOCKED.addSubnet('64:ff9b::', 96, 'ipv6'); // NAT64 (maps onto IPv4)
BLOCKED.addSubnet('100::', 64, 'ipv6'); // discard
BLOCKED.addSubnet('2001:db8::', 32, 'ipv6'); // documentation
BLOCKED.addSubnet('fc00::', 7, 'ipv6'); // unique local
BLOCKED.addSubnet('fe80::', 10, 'ipv6'); // link-local
BLOCKED.addSubnet('ff00::', 8, 'ipv6'); // multicast

/**
 * True for any address a server must not be made to fetch: loopback, private,
 * link-local / cloud metadata, CGNAT, multicast and reserved ranges, in IPv4
 * and IPv6. Anything that is not a valid IP counts as restricted.
 */
export function isPrivateOrRestrictedIp(ip: string): boolean {
  const addr = ip.trim().toLowerCase().replace(/^\[|\]$/g, '').replace(/%.*$/, '');

  if (net.isIPv4(addr)) return BLOCKED.check(addr, 'ipv4');

  if (net.isIPv6(addr)) {
    // IPv4-mapped / -compatible forms (::ffff:127.0.0.1, ::ffff:7f00:1, ::127.0.0.1)
    // reach the IPv4 address inside them, so judge that address.
    const dotted = addr.match(/^::(?:ffff:(?:0{1,4}:)?)?(\d+\.\d+\.\d+\.\d+)$/);
    if (dotted) return !net.isIPv4(dotted[1]) || BLOCKED.check(dotted[1], 'ipv4');
    const hex = addr.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (hex) {
      const hi = parseInt(hex[1], 16);
      const lo = parseInt(hex[2], 16);
      return BLOCKED.check(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`, 'ipv4');
    }
    if (addr.startsWith('::ffff:')) return true;
    return BLOCKED.check(addr, 'ipv6');
  }

  return true;
}
