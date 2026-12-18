// Keys and sign-in tokens for the local stand-in (local-supabase.mjs). None of these
// work anywhere else: the keys are made up and the tokens are signed by nobody.
export const LOCAL_SUPABASE_URL = 'http://127.0.0.1:54321';
export const LOCAL_PUBLISHABLE_KEY = 'sb_publishable_local';
export const LOCAL_SECRET_KEY = 'sb_secret_local';

const part = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');

/** A token for a made-up user, shaped like a real one: three parts, the middle one naming the user. */
export function localToken(userId, secondsLeft = 3600) {
  return `${part({ alg: 'none', typ: 'JWT' })}.${part({ sub: userId, role: 'authenticated', exp: Math.floor(Date.now() / 1000) + secondsLeft })}.local`;
}

/** The session supabase-js would hold for that user, for seeding a browser's storage. */
export function localSession(userId) {
  const expiresIn = 3600;
  return {
    access_token: localToken(userId, expiresIn),
    refresh_token: 'local-refresh-' + userId,
    token_type: 'bearer',
    expires_in: expiresIn,
    expires_at: Math.floor(Date.now() / 1000) + expiresIn,
    user: { id: userId, aud: 'authenticated', role: 'authenticated', email: '', app_metadata: {}, user_metadata: {}, created_at: new Date(0).toISOString() },
  };
}
