/** A developer's own machine. Pages served from these may always use the match server. */
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/** The origin (scheme://host[:port]) of a web address, or null if the text is not one. */
function originOf(text: string): string | null {
  try {
    const url = new URL(text.trim());
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.origin : null;
  } catch {
    return null;
  }
}

/**
 * Whether a request may use the match server, judged by its Origin header.
 *
 * Browsers attach Origin to every cross-site request and every socket handshake, so this
 * keeps other websites' pages out. A request with no Origin header is not from a browser
 * page (a script or a test) and is served: this is not a login and stops no script.
 *
 * allowList is a comma-separated list of origins, e.g. "https://squirrelhoardem.com".
 */
export function originAllowed(origin: string | null, ownOrigin: string, allowList: string): boolean {
  if (origin === null) return true;
  const asked = originOf(origin);
  // A real Origin header is already in its plain form; anything else (including "null") is refused.
  if (asked === null || asked !== origin) return false;
  if (LOCAL_HOSTS.has(new URL(asked).hostname)) return true;
  if (asked === originOf(ownOrigin)) return true;
  return allowList.split(',').some((entry) => originOf(entry) === asked);
}
