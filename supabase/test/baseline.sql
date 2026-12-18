-- What a Supabase project already has before any migration runs, as far as the
-- migrations rely on it. Used by the tests and by the local stand-in; never run
-- against a real project.
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;

create schema auth;
create table auth.users (id uuid primary key);
-- Supabase reads the signed-in user's id from the request's token; here a test sets it directly.
create function auth.uid() returns uuid language sql stable
  as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema auth to anon, authenticated, service_role;
grant usage on schema public to anon, authenticated, service_role;

-- Supabase gives the API roles everything on new tables and functions in public,
-- and leaves it to row-level security and revokes to take it back.
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
