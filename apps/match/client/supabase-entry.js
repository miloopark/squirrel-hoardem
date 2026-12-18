// The one thing the screens need from supabase-js. Bundled into public/supabase.js
// by `npm run build:client`, so the game serves it itself and loads nothing from a CDN.
export { createClient } from '@supabase/supabase-js';
