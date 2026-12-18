-- Squirrel Hoard'em: saved profiles, match results and the leaderboard.
--
-- Run this whole file in the Supabase SQL editor. It is safe to run again:
-- it makes what is missing, replaces the functions, and leaves data alone.
--
-- The shape of it: three tables that no browser can read or write directly,
-- and three functions that are the only way in.
--   ensure_profile  a signed-in player makes (or fetches) their own profile
--   record_match    the match server records a finished match   (server only)
--   leaderboard     anyone reads the top of the ladder

-- ── Tables ───────────────────────────────────────────────────────────────────

-- One row per signed-in player. `id` is the Supabase auth user.
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  -- The name shown to rivals and on the leaderboard. Always a squirrel name the game
  -- handed out (see ensure_profile), never text a player typed.
  handle text not null check (char_length(handle) between 1 and 32),
  -- Which of the five squirrels to draw.
  look smallint not null default 0 check (look between 0 and 4),
  created_at timestamptz not null default now()
);
create unique index if not exists profiles_handle_key on public.profiles (lower(handle));

-- A player's standing on the ladder. Only record_match changes it.
create table if not exists public.player_stats (
  player_id uuid primary key references public.profiles (id) on delete cascade,
  rating integer not null default 1000 check (rating >= 100),
  matches integer not null default 0 check (matches >= 0),
  wins integer not null default 0 check (wins between 0 and matches),
  -- Wins in a row right now, and the longest run ever.
  streak integer not null default 0 check (streak >= 0),
  best_streak integer not null default 0 check (best_streak >= streak),
  updated_at timestamptz not null default now()
);

-- ── ensure_profile ───────────────────────────────────────────────────────────

-- Called by the browser right after sign-in. Makes the caller's profile the first
-- time and returns it every time: { handle, look, rating, streak, best_streak, wins, matches }.
--
-- p_name is the squirrel name the browser has been using. It is kept only if it is
-- one of the game's own names; anything else is swapped for one, so the public
-- leaderboard never shows text somebody typed. A taken name gets digits added.
create or replace function public.ensure_profile(p_name text, p_look integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_names constant text[] := array[
    'maple_knight', 'acornado', 'pinecone_pat', 'bushytail', 'hazel_nutter', 'oak_and_dagger',
    'chestnut_chad', 'sir_scurry', 'walnut_wendy', 'the_stasher', 'twig_and_berry', 'nutmeg_nia'
  ];
  v_base text;
  v_handle text;
  v_tries integer := 0;
  v_digits integer;
begin
  if v_uid is null then
    raise exception 'Sign in first' using errcode = '28000';
  end if;

  if not exists (select 1 from public.profiles where id = v_uid) then
    v_base := case
      when p_name = any (v_names) then p_name
      else v_names[1 + floor(random() * array_length(v_names, 1))::integer]
    end;
    v_handle := v_base;
    loop
      begin
        insert into public.profiles (id, handle, look)
        values (v_uid, v_handle, case when p_look between 0 and 4 then p_look else 0 end);
        exit;
      exception when unique_violation then
        -- Another request made this player's profile in the meantime: nothing left to do.
        exit when exists (select 1 from public.profiles where id = v_uid);
        -- Otherwise the name is taken. Add digits, more of them the longer it takes.
        v_tries := v_tries + 1;
        if v_tries > 30 then
          raise exception 'Could not find a free name';
        end if;
        v_digits := least(2 + (v_tries - 1) / 5, 6);
        v_handle := v_base || '_' || (floor(random() * 9 * power(10, v_digits - 1)) + power(10, v_digits - 1))::bigint;
      end;
    end loop;
    insert into public.player_stats (player_id) values (v_uid) on conflict do nothing;
  end if;

  return (
    select jsonb_build_object(
      'handle', p.handle, 'look', p.look, 'rating', s.rating,
      'streak', s.streak, 'best_streak', s.best_streak, 'wins', s.wins, 'matches', s.matches)
    from public.profiles p
    join public.player_stats s on s.player_id = p.id
    where p.id = v_uid
  );
end;
$$;

revoke execute on function public.ensure_profile(text, integer) from public, anon;
grant execute on function public.ensure_profile(text, integer) to authenticated;
