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

-- ── Matches ──────────────────────────────────────────────────────────────────

-- One row per finished ladder match between two signed-in players. `id` is the
-- match id the lobby made, which is what makes recording safe to repeat.
create table if not exists public.matches (
  id uuid primary key,
  -- Null once that player has deleted their account.
  player_a uuid references public.profiles (id) on delete set null,
  player_b uuid references public.profiles (id) on delete set null,
  winner uuid references public.profiles (id) on delete set null,
  sets_a smallint not null check (sets_a between 0 and 2),
  sets_b smallint not null check (sets_b between 0 and 2),
  -- The loser was away for a whole set.
  forfeit boolean not null default false,
  memorize_ms integer not null,
  rating_a_before integer not null,
  rating_a_after integer not null,
  rating_b_before integer not null,
  rating_b_after integer not null,
  streak_a_before integer not null,
  streak_a_after integer not null,
  streak_b_before integer not null,
  streak_b_after integer not null,
  ended_at timestamptz not null default now()
);
create index if not exists matches_player_a_idx on public.matches (player_a, ended_at desc);
create index if not exists matches_player_b_idx on public.matches (player_b, ended_at desc);

-- ── record_match ─────────────────────────────────────────────────────────────

-- Called by the match server, and only by it, when a ladder match between two
-- signed-in players ends. Moves rating from the loser to the winner (Elo, K = 32),
-- extends or ends each streak, and keeps the result. Returns
--   { recorded, a: { rating_before, rating_after, streak_before, streak_after }, b: { … } }
-- Recording the same match id again changes nothing and returns the first
-- result with recorded = false, so the server can safely retry.
create or replace function public.record_match(
  p_match_id uuid,
  p_player_a uuid,
  p_player_b uuid,
  p_winner uuid,
  p_sets_a integer,
  p_sets_b integer,
  p_forfeit boolean,
  p_memorize_ms integer
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_a_won boolean;
  v_a public.player_stats%rowtype;
  v_b public.player_stats%rowtype;
  v_done public.matches%rowtype;
  v_winner_rating integer;
  v_loser_rating integer;
  v_points integer;
  v_a_rating integer;
  v_b_rating integer;
  v_a_streak integer;
  v_b_streak integer;
begin
  if p_match_id is null or p_player_a is null or p_player_b is null or p_player_a = p_player_b then
    raise exception 'A match needs an id and two different players';
  end if;
  if p_winner is null or (p_winner <> p_player_a and p_winner <> p_player_b) then
    raise exception 'The winner must be one of the two players';
  end if;
  v_a_won := p_winner = p_player_a;
  if p_sets_a not between 0 and 2 or p_sets_b not between 0 and 2
     or (not coalesce(p_forfeit, false) and (case when v_a_won then p_sets_a <> 2 or p_sets_b = 2 else p_sets_b <> 2 or p_sets_a = 2 end)) then
    raise exception 'The set score does not match the winner';
  end if;

  -- Lock both players' rows, always in the same order, so two matches ending at
  -- the same moment queue up instead of deadlocking or reading stale ratings.
  perform 1 from public.player_stats where player_id in (p_player_a, p_player_b) order by player_id for update;
  select * into v_a from public.player_stats where player_id = p_player_a;
  if not found then
    raise exception 'Player a has no profile';
  end if;
  select * into v_b from public.player_stats where player_id = p_player_b;
  if not found then
    raise exception 'Player b has no profile';
  end if;

  -- Checked after the locks, so a second call for the same match waits for the first and then sees it.
  select * into v_done from public.matches where id = p_match_id;
  if found then
    return jsonb_build_object(
      'recorded', false,
      'a', jsonb_build_object('rating_before', v_done.rating_a_before, 'rating_after', v_done.rating_a_after, 'streak_before', v_done.streak_a_before, 'streak_after', v_done.streak_a_after),
      'b', jsonb_build_object('rating_before', v_done.rating_b_before, 'rating_after', v_done.rating_b_after, 'streak_before', v_done.streak_b_before, 'streak_after', v_done.streak_b_after));
  end if;

  -- Elo: the less expected the win, the more points move. At least 1, at most 32.
  v_winner_rating := case when v_a_won then v_a.rating else v_b.rating end;
  v_loser_rating := case when v_a_won then v_b.rating else v_a.rating end;
  v_points := greatest(1, round(32 * (1 - 1.0 / (1.0 + power(10.0, (v_loser_rating - v_winner_rating) / 400.0)))))::integer;

  v_a_rating := case when v_a_won then v_a.rating + v_points else greatest(100, v_a.rating - v_points) end;
  v_b_rating := case when v_a_won then greatest(100, v_b.rating - v_points) else v_b.rating + v_points end;
  v_a_streak := case when v_a_won then v_a.streak + 1 else 0 end;
  v_b_streak := case when v_a_won then 0 else v_b.streak + 1 end;

  insert into public.matches (
    id, player_a, player_b, winner, sets_a, sets_b, forfeit, memorize_ms,
    rating_a_before, rating_a_after, rating_b_before, rating_b_after,
    streak_a_before, streak_a_after, streak_b_before, streak_b_after)
  values (
    p_match_id, p_player_a, p_player_b, p_winner, p_sets_a, p_sets_b, coalesce(p_forfeit, false), p_memorize_ms,
    v_a.rating, v_a_rating, v_b.rating, v_b_rating,
    v_a.streak, v_a_streak, v_b.streak, v_b_streak);

  update public.player_stats
  set rating = v_a_rating, matches = matches + 1, wins = wins + (case when v_a_won then 1 else 0 end),
      streak = v_a_streak, best_streak = greatest(best_streak, v_a_streak), updated_at = now()
  where player_id = p_player_a;
  update public.player_stats
  set rating = v_b_rating, matches = matches + 1, wins = wins + (case when v_a_won then 0 else 1 end),
      streak = v_b_streak, best_streak = greatest(best_streak, v_b_streak), updated_at = now()
  where player_id = p_player_b;

  return jsonb_build_object(
    'recorded', true,
    'a', jsonb_build_object('rating_before', v_a.rating, 'rating_after', v_a_rating, 'streak_before', v_a.streak, 'streak_after', v_a_streak),
    'b', jsonb_build_object('rating_before', v_b.rating, 'rating_after', v_b_rating, 'streak_before', v_b.streak, 'streak_after', v_b_streak));
end;
$$;

revoke execute on function public.record_match(uuid, uuid, uuid, uuid, integer, integer, boolean, integer) from public, anon, authenticated;
grant execute on function public.record_match(uuid, uuid, uuid, uuid, integer, integer, boolean, integer) to service_role;

-- ── leaderboard ──────────────────────────────────────────────────────────────

-- The top of the ladder, for anyone, signed in or not.
--   p_kind 'streak'  longest win streak first, rating to break ties
--   p_kind 'rating'  highest rating first
-- Only players who have finished at least one match are listed. Between 1 and
-- 100 rows come back. No player ids and nothing from auth: a row is a rank, a
-- squirrel name, a squirrel and a standing.
create or replace function public.leaderboard(p_kind text, p_limit integer default 50)
returns table (
  rank integer,
  handle text,
  look integer,
  rating integer,
  streak integer,
  best_streak integer,
  wins integer,
  matches integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_kind is null or p_kind not in ('streak', 'rating') then
    raise exception 'The leaderboard kind must be streak or rating';
  end if;

  return query
    select
      (row_number() over (
        order by (case when p_kind = 'streak' then s.best_streak end) desc nulls last, s.rating desc, s.wins desc, p.created_at, p.id
      ))::integer as place,
      p.handle, p.look::integer, s.rating, s.streak, s.best_streak, s.wins, s.matches
    from public.player_stats s
    join public.profiles p on p.id = s.player_id
    where s.matches > 0
    order by place
    limit least(greatest(coalesce(p_limit, 50), 1), 100);
end;
$$;

revoke execute on function public.leaderboard(text, integer) from public;
grant execute on function public.leaderboard(text, integer) to anon, authenticated, service_role;

create index if not exists player_stats_by_streak_idx on public.player_stats (best_streak desc, rating desc) where matches > 0;
create index if not exists player_stats_by_rating_idx on public.player_stats (rating desc) where matches > 0;

-- ── Locks ────────────────────────────────────────────────────────────────────

-- Supabase lets browsers reach every table in `public` unless told otherwise.
-- These tables are reached only through the functions above, so: row-level
-- security on with no policies (nothing matches), and the browser roles'
-- table privileges taken away as well. Supabase's advisor will note
-- "RLS enabled, no policy" for them; that is the intent.
alter table public.profiles enable row level security;
alter table public.player_stats enable row level security;
alter table public.matches enable row level security;
revoke all on table public.profiles, public.player_stats, public.matches from anon, authenticated;
