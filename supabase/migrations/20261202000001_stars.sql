-- Star tournaments.
--
-- Apply once: Supabase dashboard -> SQL Editor -> New query -> paste this
-- whole file -> Run. Safe to re-run.
--
-- 1. A 'stars' ledger kind: a star tournament prize, real chips, paid once an
--    event has ended (one-way, into chips, like quests and tournament prizes).
-- 2. star_standings(events): every player's entry in the given events.
--    Entries live in wallets.econ->'stars'->'<event id>' (written only by the
--    server, through commit_turn, with the rest of the wallet).
-- Server-only (service_role); players get display names only.

-- ------------------------------------------------------------ ledger kind --
do $$
declare c record;
begin
  for c in select conname from pg_constraint
            where conrelid = 'public.ledger'::regclass and contype = 'c'
              and pg_get_constraintdef(oid) like '%opening%'
  loop
    execute format('alter table public.ledger drop constraint %I', c.conname);
  end loop;
end $$;

alter table public.ledger add constraint ledger_kind_check check (kind in (
  'opening', 'bet', 'payout',
  'bonusWheel', 'rescueWheel', 'quests', 'promo',
  'interest', 'shop', 'vault', 'tournament', 'stars'));

alter table public.ledger add constraint ledger_kind_sign check (
  case kind
    when 'opening'     then account = 'chips' and amount > 0
    when 'bet'         then account = 'chips' and amount < 0
    when 'payout'      then account = 'chips' and amount > 0
    when 'bonusWheel'  then account = 'chips' and amount > 0
    when 'rescueWheel' then account = 'chips' and amount > 0
    when 'quests'      then account = 'chips' and amount > 0
    when 'promo'       then account = 'chips' and amount > 0
    when 'shop'        then account = 'chips' and amount < 0
    when 'interest'    then account = 'vault' and amount > 0
    when 'tournament'  then account = 'chips' and amount > 0
    when 'stars'       then account = 'chips' and amount > 0
    when 'vault'       then true   -- a transfer; commit_turn checks it nets to 0
  end);

-- ------------------------------------------------------------- standings --
create or replace function public.star_standings(p_events text[])
returns table (event text, user_id uuid, display_name text, avatar text, stars int, wagered bigint, rounds int)
language sql stable
set search_path = ''
as $$
  select s.key, w.user_id, p.display_name, p.avatar,
         (s.value->>'stars')::int, (s.value->>'wagered')::bigint, (s.value->>'rounds')::int
    from public.wallets w
    join public.profiles p on p.id = w.user_id
    cross join lateral jsonb_each(coalesce(w.econ->'stars', '{}'::jsonb)) s
   where s.key = any(p_events)
     and s.key ~ '^st_[a-z]+_[0-9]_[0-9]{12}$';
$$;

revoke all on function public.star_standings(text[]) from public, anon, authenticated;
grant execute on function public.star_standings(text[]) to service_role;
