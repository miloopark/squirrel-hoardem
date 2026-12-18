-- Squirrel Hoard'em: ensure_profile also returns the caller's own id.
--
-- Run this file in the Supabase SQL editor after 20261218000000_ladder.sql.
-- It is safe to run again.
--
-- Why: when a signed-in player joins the queue, the match server calls
-- ensure_profile as that player. Supabase checks the player's token, and the
-- answer tells the server who they are (id), what to call them and where they
-- stand, in one request. The id is what record_match later needs.
--
-- Returns { id, handle, look, rating, streak, best_streak, wins, matches }.
-- Everything else about the function is unchanged.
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
      'id', p.id, 'handle', p.handle, 'look', p.look, 'rating', s.rating,
      'streak', s.streak, 'best_streak', s.best_streak, 'wins', s.wins, 'matches', s.matches)
    from public.profiles p
    join public.player_stats s on s.player_id = p.id
    where p.id = v_uid
  );
end;
$$;

revoke execute on function public.ensure_profile(text, integer) from public, anon;
grant execute on function public.ensure_profile(text, integer) to authenticated;
