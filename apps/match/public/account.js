// Signing in, and the three things a signed-in browser asks the database for.
// Loaded after the first paint, so a guest never waits for it.
import { SUPABASE_KEY, SUPABASE_URL } from './keys.js';
import { createClient } from './supabase.js';

const client = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { storageKey: 'hoardem.auth', flowType: 'pkce', detectSessionInUrl: true, persistSession: true, autoRefreshToken: true },
});

/** The signed-in player's token, refreshed if it was about to run out, or null for a guest. */
export async function token() {
  const { data } = await client.auth.getSession();
  return data.session?.access_token ?? null;
}

/** The player's saved profile: { handle, look, rating, streak, best_streak, wins, matches }. Made on first sign-in. */
export async function loadProfile(name, look) {
  const { data, error } = await client.rpc('ensure_profile', { p_name: name, p_look: look });
  if (error) throw error;
  return data;
}

/** The top of the ladder. kind is 'streak' or 'rating'. Anyone can read it. */
export async function leaderboard(kind) {
  const { data, error } = await client.rpc('leaderboard', { p_kind: kind, p_limit: 50 });
  if (error) throw error;
  return data ?? [];
}

/** Sends the browser to Google and back here. */
export async function signIn() {
  const { error } = await client.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin } });
  if (error) throw error;
}

/** Forgets the sign-in in this browser. */
export async function signOut() {
  await client.auth.signOut({ scope: 'local' });
}

/** Calls back whenever the player signs in or out, here or in another tab. */
export function onChange(listener) {
  // Deferred: supabase-js must not be called back into from inside its own notification.
  client.auth.onAuthStateChange(() => setTimeout(listener, 0));
}
