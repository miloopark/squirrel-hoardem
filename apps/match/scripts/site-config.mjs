// @ts-check
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * The source of config.js, which tells the screens where the match server is.
 * An empty address means "the same address this page came from".
 *
 * @param {string | undefined} url the MATCH_SERVER_URL setting
 * @param {boolean} required true when the screens are hosted apart from the match server
 * @returns {string}
 */
export function siteConfig(url, required) {
  const text = (url ?? '').trim();
  if (text === '') {
    if (required) {
      throw new Error("MATCH_SERVER_URL is not set. Set it to your match server's address, for example https://squirrel-hoardem.your-name.workers.dev");
    }
    return 'export const MATCH_SERVER = "";\n';
  }

  let address;
  try {
    address = new URL(text);
  } catch {
    throw new Error(`MATCH_SERVER_URL is not a web address: ${text}`);
  }
  const secure = address.protocol === 'https:' || (address.protocol === 'http:' && LOCAL_HOSTS.has(address.hostname));
  const bare = address.pathname === '/' && address.search === '' && address.hash === '' && address.username === '' && address.password === '';
  if (!secure || !bare) throw new Error(`MATCH_SERVER_URL must be https://host with nothing after it. Got: ${text}`);
  return `export const MATCH_SERVER = ${JSON.stringify(address.origin)};\n`;
}
