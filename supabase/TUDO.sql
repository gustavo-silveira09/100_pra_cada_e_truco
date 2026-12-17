-- =====================================================================
-- 100 PRA CADA + TRUCO PAULISTA  |  Schema, RLS, RPCs e Realtime
-- Execute no SQL Editor do Supabase (ou `supabase db push`).
-- Princípio de segurança: o cliente NUNCA escreve saldo, lances, compras ou placares
-- diretamente. Tudo passa por funções SECURITY DEFINER (validação no servidor) ou
-- por Edge Functions com service role.
-- =====================================================================

-- ---------------------------------------------------------------- perfis
create table if not exists profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text unique not null check (char_length(username) between 3 and 24),
  avatar_url text,
  wins int not null default 0, draws int not null default 0, losses int not null default 0,
  goals_for int not null default 0, goals_against int not null default 0, titles int not null default 0,
  truco_wins int not null default 0, truco_losses int not null default 0,
  created_at timestamptz not null default now()
);

create or replace function handle_new_user() returns trigger language plpgsql security definer set search_path = public as $$
declare base text; uname text;
begin
  base := coalesce(nullif(regexp_replace(coalesce(new.raw_user_meta_data->>'name', split_part(new.email, '@', 1), 'jogador'), '[^a-zA-Z0-9_]', '', 'g'), ''), 'jogador');
  base := substr(base, 1, 18);
  if char_length(base) < 3 then base := base || 'xxx'; end if;
  uname := base;
  while exists (select 1 from profiles where username = uname) loop
    uname := base || floor(random() * 9000 + 1000)::int;
  end loop;
  insert into profiles (id, username, avatar_url)
  values (new.id, uname, coalesce(new.raw_user_meta_data->>'avatar_url', 'https://api.dicebear.com/9.x/thumbs/svg?seed=' || uname));
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function handle_new_user();

-- ---------------------------------------------------------------- amigos
create table if not exists friendships (
  id uuid primary key default gen_random_uuid(),
  requester uuid not null references profiles(id) on delete cascade,
  addressee uuid not null references profiles(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted')),
  created_at timestamptz not null default now(),
  check (requester <> addressee)
);
create unique index if not exists friendships_pair on friendships (least(requester, addressee), greatest(requester, addressee));

-- ---------------------------------------------------------------- salas
create table if not exists rooms (
  id uuid primary key default gen_random_uuid(),
  code text unique not null,
  name text not null check (char_length(name) between 2 and 40),
  game text not null check (game in ('cem_pra_cada', 'truco')),
  is_public boolean not null default true,
  host_id uuid not null references profiles(id),
  max_players int not null check (max_players between 2 and 10),
  status text not null default 'lobby' check (status in ('lobby', 'auction', 'lineup', 'matches', 'playing', 'finished')),
  settings jsonb not null default '{}',
  created_at timestamptz not null default now()
);

create table if not exists room_players (
  room_id uuid not null references rooms(id) on delete cascade,
  user_id uuid not null references profiles(id) on delete cascade,
  seat int not null,
  balance numeric(8, 2) not null default 100,
  spent numeric(8, 2) not null default 0,
  last_seen timestamptz not null default now(),
  joined_at timestamptz not null default now(),
  primary key (room_id, user_id),
  unique (room_id, seat)
);

create table if not exists room_messages (
  id bigint generated always as identity primary key,
  room_id uuid not null references rooms(id) on delete cascade,
  user_id uuid not null references profiles(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 300),
  created_at timestamptz not null default now()
);
create index if not exists room_messages_room on room_messages (room_id, id);

create or replace function is_member(r uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from room_players where room_id = r and user_id = auth.uid())
$$;

-- ---------------------------------------------------------------- mercado de jogadores
create table if not exists players (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  photo_url text,
  nationality text not null,
  age int not null,
  position text not null check (position in ('GOL', 'ZAG', 'LAT', 'VOL', 'MEI', 'PON', 'ATA')),
  overall int not null check (overall between 1 and 99),
  pace int not null, shooting int not null, passing int not null, dribbling int not null, defending int not null, physical int not null,
  base_price numeric(6, 1) not null,
  is_real boolean not null default false
);
create index if not exists players_pos on players (position, overall desc);

-- ---------------------------------------------------------------- leilão
create table if not exists auction_lots (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references rooms(id) on delete cascade,
  order_idx int not null,
  player_id uuid not null references players(id),
  status text not null default 'queued' check (status in ('queued', 'active', 'sold', 'unsold')),
  base_price numeric(6, 1) not null,
  current_bid numeric(8, 2),
  current_bidder uuid references profiles(id),
  ends_at timestamptz,
  winner uuid references profiles(id),
  sold_price numeric(8, 2),
  unique (room_id, order_idx), unique (room_id, player_id)
);
create table if not exists bids (
  id bigint generated always as identity primary key,
  lot_id uuid not null references auction_lots(id) on delete cascade,
  room_id uuid not null references rooms(id) on delete cascade,
  user_id uuid not null references profiles(id),
  amount numeric(8, 2) not null,
  created_at timestamptz not null default now()
);
create table if not exists squad (
  room_id uuid not null references rooms(id) on delete cascade,
  user_id uuid not null references profiles(id),
  player_id uuid not null references players(id),
  price numeric(8, 2) not null,
  primary key (room_id, player_id) -- impede dois compradores para o mesmo jogador
);
create table if not exists transactions (
  id bigint generated always as identity primary key,
  room_id uuid not null references rooms(id) on delete cascade,
  user_id uuid not null references profiles(id),
  kind text not null default 'compra',
  amount numeric(8, 2) not null,
  description text not null,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- escalações, partidas
create table if not exists lineups (
  room_id uuid not null references rooms(id) on delete cascade,
  user_id uuid not null references profiles(id),
  formation text not null default '4-3-3',
  slots jsonb not null default '[]',      -- 11 ids (ou null) na ordem dos slots da formação
  bench jsonb not null default '[]',
  captain uuid, fk_taker uuid, pk_taker uuid,
  strategy text not null default 'equilibrada' check (strategy in ('equilibrada', 'ofensiva', 'defensiva', 'contra-ataque', 'posse')),
  ready boolean not null default false,
  primary key (room_id, user_id)
);
create table if not exists matches (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references rooms(id) on delete cascade,
  stage text not null default 'liga',      -- liga | oitavas | quartas | semi | final
  round int not null default 1,
  home uuid not null references profiles(id),
  away uuid not null references profiles(id),
  score_home int not null, score_away int not null,
  penalties jsonb, winner uuid references profiles(id),
  events jsonb not null default '[]', stats jsonb not null default '{}', players jsonb not null default '{}',
  seed bigint not null,
  starts_at timestamptz not null            -- todos os clientes reproduzem a partida sincronizados a partir daqui
);
create index if not exists matches_room on matches (room_id, round);

-- ---------------------------------------------------------------- truco
create table if not exists truco_games (
  id uuid primary key default gen_random_uuid(),
  room_id uuid unique not null references rooms(id) on delete cascade,
  public_state jsonb not null,
  version int not null default 0,
  updated_at timestamptz not null default now()
);
create table if not exists truco_private (game_id uuid primary key references truco_games(id) on delete cascade, state jsonb not null);
create table if not exists truco_hands (
  game_id uuid not null references truco_games(id) on delete cascade,
  seat int not null, user_id uuid not null references profiles(id),
  cards jsonb not null, primary key (game_id, seat)
);

-- =====================================================================
-- RLS
-- =====================================================================
alter table profiles enable row level security;       alter table friendships enable row level security;
alter table rooms enable row level security;          alter table room_players enable row level security;
alter table room_messages enable row level security;  alter table players enable row level security;
alter table auction_lots enable row level security;   alter table bids enable row level security;
alter table squad enable row level security;          alter table transactions enable row level security;
alter table lineups enable row level security;        alter table matches enable row level security;
alter table truco_games enable row level security;    alter table truco_private enable row level security; -- sem policy: só service role
alter table truco_hands enable row level security;

drop policy if exists p_profiles_read on profiles;    create policy p_profiles_read on profiles for select to authenticated using (true);
drop policy if exists p_profiles_upd on profiles;     create policy p_profiles_upd on profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());
-- impede o usuário de alterar as próprias estatísticas pelo cliente
revoke update on profiles from authenticated; grant update (username, avatar_url) on profiles to authenticated;

drop policy if exists p_fr_read on friendships;       create policy p_fr_read on friendships for select to authenticated using (auth.uid() in (requester, addressee));
drop policy if exists p_fr_ins on friendships;        create policy p_fr_ins on friendships for insert to authenticated with check (requester = auth.uid() and status = 'pending');
drop policy if exists p_fr_upd on friendships;        create policy p_fr_upd on friendships for update to authenticated using (addressee = auth.uid()) with check (addressee = auth.uid());
drop policy if exists p_fr_del on friendships;        create policy p_fr_del on friendships for delete to authenticated using (auth.uid() in (requester, addressee));

drop policy if exists p_rooms_read on rooms;          create policy p_rooms_read on rooms for select to authenticated using (is_member(id) or host_id = auth.uid());
drop policy if exists p_rp_read on room_players;      create policy p_rp_read on room_players for select to authenticated using (is_member(room_id));
drop policy if exists p_msg_read on room_messages;    create policy p_msg_read on room_messages for select to authenticated using (is_member(room_id));
drop policy if exists p_msg_ins on room_messages;     create policy p_msg_ins on room_messages for insert to authenticated with check (user_id = auth.uid() and is_member(room_id));
drop policy if exists p_players_read on players;      create policy p_players_read on players for select to authenticated using (true);
drop policy if exists p_lots_read on auction_lots;    create policy p_lots_read on auction_lots for select to authenticated using (is_member(room_id));
drop policy if exists p_bids_read on bids;            create policy p_bids_read on bids for select to authenticated using (is_member(room_id));
drop policy if exists p_squad_read on squad;          create policy p_squad_read on squad for select to authenticated using (is_member(room_id));
drop policy if exists p_tx_read on transactions;      create policy p_tx_read on transactions for select to authenticated using (is_member(room_id));
-- escalações só ficam visíveis aos adversários depois do início das partidas
drop policy if exists p_lu_read on lineups;           create policy p_lu_read on lineups for select to authenticated using (
  user_id = auth.uid() or (is_member(room_id) and exists (select 1 from rooms r where r.id = room_id and r.status in ('matches', 'finished'))));
drop policy if exists p_matches_read on matches;      create policy p_matches_read on matches for select to authenticated using (is_member(room_id));
drop policy if exists p_tg_read on truco_games;       create policy p_tg_read on truco_games for select to authenticated using (is_member(room_id));
drop policy if exists p_th_read on truco_hands;       create policy p_th_read on truco_hands for select to authenticated using (user_id = auth.uid());

-- Storage: bucket público de avatares, cada usuário escreve só na própria pasta
insert into storage.buckets (id, name, public) values ('avatars', 'avatars', true) on conflict do nothing;
drop policy if exists "avatars read" on storage.objects;  create policy "avatars read" on storage.objects for select using (bucket_id = 'avatars');
drop policy if exists "avatars write" on storage.objects; create policy "avatars write" on storage.objects for insert to authenticated with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "avatars update" on storage.objects; create policy "avatars update" on storage.objects for update to authenticated using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

-- =====================================================================
-- RPCs
-- =====================================================================
create or replace function server_time() returns timestamptz language sql stable as $$ select now() $$;

create or replace function send_friend_request(p_username text) returns void language plpgsql security definer set search_path = public as $$
declare t uuid;
begin
  select id into t from profiles where lower(username) = lower(trim(p_username));
  if t is null then raise exception 'Jogador não encontrado'; end if;
  if t = auth.uid() then raise exception 'Você não pode adicionar a si mesmo'; end if;
  if exists (select 1 from friendships where least(requester, addressee) = least(auth.uid(), t) and greatest(requester, addressee) = greatest(auth.uid(), t)) then
    raise exception 'Já existe uma solicitação ou amizade com este jogador'; end if;
  insert into friendships (requester, addressee) values (auth.uid(), t);
end $$;

create or replace function create_room(p_name text, p_game text, p_public boolean, p_max int, p_settings jsonb default '{}')
returns rooms language plpgsql security definer set search_path = public as $$
declare r rooms; v_code text; s jsonb;
begin
  if auth.uid() is null then raise exception 'Não autenticado'; end if;
  if p_game not in ('cem_pra_cada', 'truco') then raise exception 'Jogo inválido'; end if;
  if p_game = 'truco' and p_max not in (2, 4) then raise exception 'O truco aceita 2 ou 4 jogadores'; end if;
  if p_game = 'cem_pra_cada' and (p_max < 2 or p_max > 10) then raise exception 'Salas de 2 a 10 jogadores'; end if;
  s := jsonb_build_object('budget', 100, 'timer', 20, 'increment', 0.5, 'max_squad', 16, 'mode', 'league') || coalesce(p_settings, '{}');
  s := s || jsonb_build_object('timer', least(30, greatest(15, (s->>'timer')::int)), 'budget', 100);
  loop
    v_code := upper(substr(md5(random()::text || clock_timestamp()::text), 1, 6)); -- sem depender de pgcrypto (fica no schema extensions no Supabase)
    exit when length(v_code) = 6 and not exists (select 1 from rooms where code = v_code);
  end loop;
  insert into rooms (code, name, game, is_public, host_id, max_players, settings)
  values (v_code, trim(p_name), p_game, p_public, auth.uid(), p_max, s) returning * into r;
  insert into room_players (room_id, user_id, seat, balance) values (r.id, auth.uid(), 0, (s->>'budget')::numeric);
  return r;
end $$;

create or replace function join_room(p_code text) returns rooms language plpgsql security definer set search_path = public as $$
declare r rooms; v_seat int;
begin
  if auth.uid() is null then raise exception 'Não autenticado'; end if;
  select * into r from rooms where code = upper(trim(p_code)) for update;
  if not found then raise exception 'Sala não encontrada'; end if;
  if exists (select 1 from room_players where room_id = r.id and user_id = auth.uid()) then   -- reconexão
    update room_players set last_seen = now() where room_id = r.id and user_id = auth.uid();
    return r;
  end if;
  if r.status <> 'lobby' then raise exception 'A partida desta sala já começou'; end if;
  select min(g) into v_seat from generate_series(0, r.max_players - 1) g where g not in (select seat from room_players where room_id = r.id);
  if v_seat is null then raise exception 'Sala cheia'; end if;
  insert into room_players (room_id, user_id, seat, balance) values (r.id, auth.uid(), v_seat, (r.settings->>'budget')::numeric);
  return r;
end $$;

create or replace function list_public_rooms(p_game text default null)
returns table (id uuid, code text, name text, game text, max_players int, players bigint, host_name text) language sql stable security definer set search_path = public as $$
  select r.id, r.code, r.name, r.game, r.max_players, (select count(*) from room_players rp where rp.room_id = r.id), p.username
  from rooms r join profiles p on p.id = r.host_id
  where r.is_public and r.status = 'lobby' and (p_game is null or r.game = p_game)
    and (select count(*) from room_players rp where rp.room_id = r.id) < r.max_players
  order by r.created_at desc limit 50
$$;

create or replace function leave_room(p_room uuid) returns void language plpgsql security definer set search_path = public as $$
declare r rooms; nh uuid;
begin
  select * into r from rooms where id = p_room for update;
  if not found or not is_member(p_room) then return; end if;
  if r.status <> 'lobby' then return; end if;  -- partida em andamento: o jogador só fica offline e pode reconectar
  delete from room_players where room_id = p_room and user_id = auth.uid();
  if not exists (select 1 from room_players where room_id = p_room) then delete from rooms where id = p_room; return; end if;
  if r.host_id = auth.uid() then
    select user_id into nh from room_players where room_id = p_room order by joined_at limit 1;
    update rooms set host_id = nh where id = p_room;
  end if;
end $$;

create or replace function kick_player(p_room uuid, p_user uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from rooms where id = p_room and host_id = auth.uid() and status = 'lobby') then raise exception 'Apenas o anfitrião pode expulsar, e só no lobby'; end if;
  if p_user = auth.uid() then raise exception 'Você não pode se expulsar'; end if;
  delete from room_players where room_id = p_room and user_id = p_user;
end $$;

create or replace function set_room_settings(p_room uuid, p_settings jsonb) returns void language plpgsql security definer set search_path = public as $$
declare s jsonb;
begin
  if not exists (select 1 from rooms where id = p_room and host_id = auth.uid() and status = 'lobby') then raise exception 'Apenas o anfitrião pode alterar, e só no lobby'; end if;
  select settings || (p_settings - 'budget') into s from rooms where id = p_room;
  s := s || jsonb_build_object('timer', least(30, greatest(15, (s->>'timer')::int)), 'increment', least(5, greatest(0.1, (s->>'increment')::numeric)));
  update rooms set settings = s where id = p_room;
end $$;

create or replace function heartbeat(p_room uuid) returns void language sql security definer set search_path = public as $$
  update room_players set last_seen = now() where room_id = p_room and user_id = auth.uid()
$$;

-- ---------------------------------------------------------------- leilão
create or replace function activate_next_lot(p_room uuid) returns boolean language plpgsql security definer set search_path = public as $$
declare l auction_lots; v_timer int;
begin
  select (settings->>'timer')::int into v_timer from rooms where id = p_room;
  select * into l from auction_lots where room_id = p_room and status = 'queued' order by order_idx limit 1 for update;
  if not found then
    update rooms set status = 'lineup' where id = p_room;
    insert into lineups (room_id, user_id) select p_room, user_id from room_players where room_id = p_room on conflict do nothing;
    return false;
  end if;
  update auction_lots set status = 'active', ends_at = now() + make_interval(secs => v_timer) where id = l.id;
  return true;
end $$;
revoke all on function activate_next_lot(uuid) from public, anon, authenticated;

create or replace function start_auction(p_room uuid) returns void language plpgsql security definer set search_path = public as $$
declare r rooms; n int; total int;
begin
  select * into r from rooms where id = p_room for update;
  if not found or r.host_id <> auth.uid() then raise exception 'Apenas o anfitrião pode iniciar'; end if;
  if r.game <> 'cem_pra_cada' or r.status <> 'lobby' then raise exception 'Sala não pode iniciar o leilão'; end if;
  select count(*) into n from room_players where room_id = p_room;
  if n < 2 then raise exception 'São necessários pelo menos 2 participantes'; end if;
  total := least(150, coalesce((r.settings->>'lots')::int, n * 16));
  insert into auction_lots (room_id, order_idx, player_id, base_price)
  select p_room, row_number() over (order by random()), id, base_price from (
    select * from (select * from players where position = 'GOL' order by random() limit ceil(total * 0.08)) a union all
    select * from (select * from players where position = 'ZAG' order by random() limit ceil(total * 0.18)) b union all
    select * from (select * from players where position = 'LAT' order by random() limit ceil(total * 0.13)) c union all
    select * from (select * from players where position = 'VOL' order by random() limit ceil(total * 0.13)) d union all
    select * from (select * from players where position = 'MEI' order by random() limit ceil(total * 0.18)) e union all
    select * from (select * from players where position = 'PON' order by random() limit ceil(total * 0.13)) f union all
    select * from (select * from players where position = 'ATA' order by random() limit ceil(total * 0.17)) g
  ) picked;
  update rooms set status = 'auction' where id = p_room;
  perform activate_next_lot(p_room);
end $$;

create or replace function place_bid(p_lot uuid, p_amount numeric) returns void language plpgsql security definer set search_path = public as $$
declare l auction_lots; rp room_players; s jsonb; inc numeric; cnt int; minbid numeric;
begin
  p_amount := round(p_amount, 1);
  select * into l from auction_lots where id = p_lot for update;
  if not found then raise exception 'Lote inexistente'; end if;
  select * into rp from room_players where room_id = l.room_id and user_id = auth.uid() for update;
  if not found then raise exception 'Você não está nesta sala'; end if;
  if l.status <> 'active' or now() >= l.ends_at then raise exception 'O leilão deste jogador já encerrou'; end if;
  select settings into s from rooms where id = l.room_id;
  inc := coalesce((s->>'increment')::numeric, 0.5);
  minbid := case when l.current_bidder is null then l.base_price else l.current_bid + inc end;
  if p_amount < minbid then raise exception 'Lance mínimo: R$ % mi', minbid; end if;
  if l.current_bidder = auth.uid() then raise exception 'Você já está com o maior lance'; end if;
  if p_amount > rp.balance then raise exception 'Saldo insuficiente (R$ % mi)', rp.balance; end if;
  select count(*) into cnt from squad where room_id = l.room_id and user_id = auth.uid();
  if cnt >= coalesce((s->>'max_squad')::int, 16) then raise exception 'Seu elenco já está completo'; end if;
  update auction_lots set current_bid = p_amount, current_bidder = auth.uid(),
    ends_at = case when ends_at - now() <= interval '5 seconds' then now() + interval '8 seconds' else ends_at end -- reinicia nos segundos finais
  where id = l.id;
  insert into bids (lot_id, room_id, user_id, amount) values (l.id, l.room_id, auth.uid(), p_amount);
end $$;

create or replace function finalize_lot(l auction_lots, p_advance boolean) returns void language plpgsql security definer set search_path = public as $$
declare rp room_players; pl players;
begin
  select * into pl from players where id = l.player_id;
  if l.current_bidder is not null then
    select * into rp from room_players where room_id = l.room_id and user_id = l.current_bidder for update;
    if rp.balance >= l.current_bid then
      update room_players set balance = balance - l.current_bid, spent = spent + l.current_bid where room_id = l.room_id and user_id = l.current_bidder;
      insert into squad (room_id, user_id, player_id, price) values (l.room_id, l.current_bidder, l.player_id, l.current_bid);
      insert into transactions (room_id, user_id, amount, description) values (l.room_id, l.current_bidder, l.current_bid, 'Compra de ' || pl.name);
      update auction_lots set status = 'sold', winner = l.current_bidder, sold_price = l.current_bid where id = l.id;
    else
      update auction_lots set status = 'unsold' where id = l.id;
    end if;
  else
    update auction_lots set status = 'unsold' where id = l.id;
  end if;
  if p_advance then perform activate_next_lot(l.room_id); end if;
end $$;
revoke all on function finalize_lot(auction_lots, boolean) from public, anon, authenticated;

-- qualquer participante pode chamar quando o cronômetro zera; é idempotente (lock na linha do lote)
create or replace function close_lot(p_lot uuid) returns void language plpgsql security definer set search_path = public as $$
declare l auction_lots;
begin
  select * into l from auction_lots where id = p_lot for update;
  if not found or l.status <> 'active' then return; end if;
  if not is_member(l.room_id) then raise exception 'Sem permissão'; end if;
  if now() < l.ends_at then raise exception 'O cronômetro ainda não terminou'; end if;
  perform finalize_lot(l, true);
end $$;

create or replace function end_auction(p_room uuid) returns void language plpgsql security definer set search_path = public as $$
declare l auction_lots;
begin
  if not exists (select 1 from rooms where id = p_room and host_id = auth.uid() and status = 'auction') then raise exception 'Apenas o anfitrião pode encerrar o leilão'; end if;
  select * into l from auction_lots where room_id = p_room and status = 'active' for update;
  if found then perform finalize_lot(l, false); end if;
  update auction_lots set status = 'unsold' where room_id = p_room and status = 'queued';
  update rooms set status = 'lineup' where id = p_room;
  insert into lineups (room_id, user_id) select p_room, user_id from room_players where room_id = p_room on conflict do nothing;
end $$;

-- ---------------------------------------------------------------- escalação
create or replace function save_lineup(p_room uuid, p_formation text, p_slots jsonb, p_bench jsonb, p_captain uuid, p_fk uuid, p_pk uuid, p_strategy text, p_ready boolean)
returns void language plpgsql security definer set search_path = public as $$
declare bad int; filled int; dup int;
begin
  if not is_member(p_room) then raise exception 'Você não está nesta sala'; end if;
  if not exists (select 1 from rooms where id = p_room and status = 'lineup') then raise exception 'A escalação não está aberta'; end if;
  if p_formation not in ('4-3-3', '4-4-2', '4-2-3-1', '3-5-2', '3-4-3', '5-3-2') then raise exception 'Formação inválida'; end if;
  if jsonb_array_length(p_slots) <> 11 then raise exception 'A escalação precisa de 11 posições'; end if;
  if jsonb_array_length(p_bench) > 7 then raise exception 'Máximo de 7 reservas'; end if;
  select count(*) into bad from (select x from jsonb_array_elements_text(p_slots) e(x) union all select x from jsonb_array_elements_text(p_bench) e(x)) q
    where x is not null and not exists (select 1 from squad where room_id = p_room and user_id = auth.uid() and player_id = x::uuid);
  if bad > 0 then raise exception 'Há jogadores que não pertencem ao seu elenco'; end if;
  select count(x), count(distinct x) into filled, dup from (select x from jsonb_array_elements_text(p_slots) e(x) union all select x from jsonb_array_elements_text(p_bench) e(x)) q where x is not null;
  if filled <> dup then raise exception 'Jogador repetido na escalação'; end if;
  if p_ready and (select count(x) from jsonb_array_elements_text(p_slots) e(x) where x is not null) < 11 then raise exception 'Complete os 11 titulares antes de confirmar'; end if;
  update lineups set formation = p_formation, slots = p_slots, bench = p_bench, captain = p_captain, fk_taker = p_fk, pk_taker = p_pk,
    strategy = p_strategy, ready = p_ready where room_id = p_room and user_id = auth.uid();
end $$;

-- ---------------------------------------------------------------- views (respeitam RLS)
create or replace view standings with (security_invoker = true) as
with m as (
  select room_id, home as u, score_home as gf, score_away as ga from matches where stage = 'liga' and starts_at + interval '110 seconds' <= now()
  union all
  select room_id, away, score_away, score_home from matches where stage = 'liga' and starts_at + interval '110 seconds' <= now()
)
select rp.room_id, rp.user_id, p.username,
  count(m.u) as played,
  count(*) filter (where m.gf > m.ga) as wins, count(*) filter (where m.gf = m.ga) as draws, count(*) filter (where m.gf < m.ga) as losses,
  coalesce(sum(m.gf), 0) as goals_for, coalesce(sum(m.ga), 0) as goals_against, coalesce(sum(m.gf - m.ga), 0) as goal_diff,
  count(*) filter (where m.gf > m.ga) * 3 + count(*) filter (where m.gf = m.ga) as points
from room_players rp join profiles p on p.id = rp.user_id
left join m on m.room_id = rp.room_id and m.u = rp.user_id
group by rp.room_id, rp.user_id, p.username;

create or replace view top_scorers with (security_invoker = true) as
select m.room_id, kv.key as player_id, kv.value->>'name' as name,
  case when (kv.value->>'team')::int = 0 then m.home else m.away end as user_id,
  sum((kv.value->>'goals')::int) as goals, sum((kv.value->>'assists')::int) as assists
from matches m, jsonb_each(m.players) kv
where m.starts_at + interval '110 seconds' <= now()
group by m.room_id, kv.key, kv.value->>'name', case when (kv.value->>'team')::int = 0 then m.home else m.away end
having sum((kv.value->>'goals')::int) > 0 or sum((kv.value->>'assists')::int) > 0;

create or replace view ranking with (security_invoker = true) as
select id, username, avatar_url, wins, draws, losses, goals_for, goals_against, titles, truco_wins, truco_losses,
  wins * 3 + draws as points from profiles;

-- =====================================================================
-- Realtime
-- =====================================================================
do $$
declare t text;
begin
  foreach t in array array['rooms', 'room_players', 'room_messages', 'auction_lots', 'bids', 'squad', 'transactions', 'lineups', 'matches', 'truco_games', 'truco_hands', 'friendships'] loop
    begin execute format('alter publication supabase_realtime add table %I', t);
    exception when duplicate_object then null; end;
  end loop;
end $$;
alter table auction_lots replica identity full;
alter table room_players replica identity full;
-- Encerra a sala (anfitrião) depois que o campeonato terminou.
create or replace function finish_room(p_room uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from rooms where id = p_room and host_id = auth.uid() and status = 'matches') then raise exception 'Apenas o anfitrião pode encerrar a sala'; end if;
  if exists (select 1 from matches where room_id = p_room and starts_at + interval '110 seconds' > now()) then raise exception 'Ainda há partidas em andamento'; end if;
  update rooms set status = 'finished' where id = p_room;
end $$;
-- Cria o perfil do usuário logado se o trigger não tiver criado (ex.: conta criada antes das migrations).
create or replace function ensure_profile() returns profiles language plpgsql security definer set search_path = public as $$
declare p profiles; u auth.users; base text; uname text;
begin
  if auth.uid() is null then raise exception 'Não autenticado'; end if;
  select * into p from profiles where id = auth.uid();
  if found then return p; end if;
  select * into u from auth.users where id = auth.uid();
  base := coalesce(nullif(regexp_replace(coalesce(u.raw_user_meta_data->>'name', split_part(u.email, '@', 1), 'jogador'), '[^a-zA-Z0-9_]', '', 'g'), ''), 'jogador');
  base := substr(base, 1, 18);
  if char_length(base) < 3 then base := base || 'xxx'; end if;
  uname := base;
  while exists (select 1 from profiles where username = uname) loop uname := base || floor(random() * 9000 + 1000)::int; end loop;
  insert into profiles (id, username, avatar_url) values (auth.uid(), uname, coalesce(u.raw_user_meta_data->>'avatar_url', 'https://api.dicebear.com/9.x/thumbs/svg?seed=' || uname)) returning * into p;
  return p;
end $$;
-- Gerado por scripts/gen-seed.mjs  (jogadores reais: valores aproximados; fictícios: gerados)
truncate table players cascade;
insert into players (name, photo_url, nationality, age, position, overall, pace, shooting, passing, dribbling, defending, physical, base_price, is_real) values
('Lionel Messi','https://api.dicebear.com/9.x/avataaars/svg?seed=Lionel%20Messi','Argentina',39,'ATA',88,91,91,77,89,56,84,33.5,true),
('Kylian Mbappé','https://api.dicebear.com/9.x/avataaars/svg?seed=Kylian%20Mbapp%C3%A9','França',27,'ATA',91,97,97,80,93,57,90,41.5,true),
('Erling Haaland','https://api.dicebear.com/9.x/avataaars/svg?seed=Erling%20Haaland','Noruega',26,'ATA',91,91,93,85,93,64,91,41.5,true),
('Vinícius Júnior','https://api.dicebear.com/9.x/avataaars/svg?seed=Vin%C3%ADcius%20J%C3%BAnior','Brasil',26,'PON',90,94,91,86,96,68,80,38.5,true),
('Neymar','https://api.dicebear.com/9.x/avataaars/svg?seed=Neymar','Brasil',34,'PON',82,86,78,85,90,57,71,20,true),
('Lamine Yamal','https://api.dicebear.com/9.x/avataaars/svg?seed=Lamine%20Yamal','Espanha',19,'PON',89,97,87,87,93,62,80,36,true),
('Raphinha','https://api.dicebear.com/9.x/avataaars/svg?seed=Raphinha','Brasil',29,'PON',87,93,81,83,91,60,79,31,true),
('Rodrygo','https://api.dicebear.com/9.x/avataaars/svg?seed=Rodrygo','Brasil',25,'PON',83,93,77,81,92,55,73,22,true),
('Endrick','https://api.dicebear.com/9.x/avataaars/svg?seed=Endrick','Brasil',20,'ATA',78,85,86,71,81,47,79,12.5,true),
('Mohamed Salah','https://api.dicebear.com/9.x/avataaars/svg?seed=Mohamed%20Salah','Egito',34,'PON',87,91,83,89,97,61,81,31,true),
('Harry Kane','https://api.dicebear.com/9.x/avataaars/svg?seed=Harry%20Kane','Inglaterra',33,'ATA',89,92,96,84,86,61,91,36,true),
('Cristiano Ronaldo','https://api.dicebear.com/9.x/avataaars/svg?seed=Cristiano%20Ronaldo','Portugal',41,'ATA',82,83,92,75,84,50,80,20,true),
('Rodri','https://api.dicebear.com/9.x/avataaars/svg?seed=Rodri','Espanha',30,'VOL',90,82,72,91,84,95,96,38.5,true),
('Casemiro','https://api.dicebear.com/9.x/avataaars/svg?seed=Casemiro','Brasil',34,'VOL',80,74,62,79,72,81,82,16,true),
('Bruno Guimarães','https://api.dicebear.com/9.x/avataaars/svg?seed=Bruno%20Guimar%C3%A3es','Brasil',28,'MEI',85,80,78,89,92,73,77,26,true),
('Jude Bellingham','https://api.dicebear.com/9.x/avataaars/svg?seed=Jude%20Bellingham','Inglaterra',23,'MEI',89,87,84,92,92,77,87,36,true),
('Pedri','https://api.dicebear.com/9.x/avataaars/svg?seed=Pedri','Espanha',23,'MEI',87,87,83,92,91,74,81,31,true),
('Kevin De Bruyne','https://api.dicebear.com/9.x/avataaars/svg?seed=Kevin%20De%20Bruyne','Bélgica',35,'MEI',86,82,78,91,93,75,84,28.5,true),
('Luka Modrić','https://api.dicebear.com/9.x/avataaars/svg?seed=Luka%20Modri%C4%87','Croácia',40,'MEI',80,74,75,87,85,65,76,16,true),
('Virgil van Dijk','https://api.dicebear.com/9.x/avataaars/svg?seed=Virgil%20van%20Dijk','Holanda',35,'ZAG',86,77,57,78,65,94,94,28.5,true),
('Marquinhos','https://api.dicebear.com/9.x/avataaars/svg?seed=Marquinhos','Brasil',32,'ZAG',85,76,62,79,70,94,88,26,true),
('Éder Militão','https://api.dicebear.com/9.x/avataaars/svg?seed=%C3%89der%20Milit%C3%A3o','Brasil',28,'ZAG',84,78,58,78,63,87,84,24,true),
('Gabriel Magalhães','https://api.dicebear.com/9.x/avataaars/svg?seed=Gabriel%20Magalh%C3%A3es','Brasil',28,'ZAG',86,80,65,78,71,88,88,28.5,true),
('Alisson','https://api.dicebear.com/9.x/avataaars/svg?seed=Alisson','Brasil',33,'GOL',89,66,46,78,58,94,84,36,true),
('Thibaut Courtois','https://api.dicebear.com/9.x/avataaars/svg?seed=Thibaut%20Courtois','Bélgica',34,'GOL',89,67,43,74,55,88,82,36,true),
('Danilo','https://api.dicebear.com/9.x/avataaars/svg?seed=Danilo','Brasil',35,'LAT',78,80,63,76,72,77,82,12.5,true),
('Wesley','https://api.dicebear.com/9.x/avataaars/svg?seed=Wesley','Brasil',23,'LAT',78,80,63,77,75,72,75,12.5,true),
('Santiago Mejía','https://api.dicebear.com/9.x/avataaars/svg?seed=Santiago%20Mej%C3%ADa','Colômbia',22,'GOL',71,48,25,60,34,75,64,4,false),
('Davide Bianchi','https://api.dicebear.com/9.x/avataaars/svg?seed=Davide%20Bianchi','Itália',29,'GOL',85,62,42,67,52,87,82,26,false),
('Nicolás Gómez','https://api.dicebear.com/9.x/avataaars/svg?seed=Nicol%C3%A1s%20G%C3%B3mez','Argentina',34,'GOL',73,46,31,54,37,80,66,6,false),
('Álvaro Ortega','https://api.dicebear.com/9.x/avataaars/svg?seed=%C3%81lvaro%20Ortega','Espanha',34,'GOL',76,54,33,57,41,77,74,9.5,false),
('Sora Kobayashi','https://api.dicebear.com/9.x/avataaars/svg?seed=Sora%20Kobayashi','Japão',23,'GOL',73,47,29,59,36,72,70,6,false),
('André Carvalho','https://api.dicebear.com/9.x/avataaars/svg?seed=Andr%C3%A9%20Carvalho','Portugal',19,'GOL',61,35,25,46,27,62,59,0.5,false),
('Santiago Paredes','https://api.dicebear.com/9.x/avataaars/svg?seed=Santiago%20Paredes','Argentina',29,'GOL',78,51,32,66,41,82,77,12.5,false),
('Sergio Navarro','https://api.dicebear.com/9.x/avataaars/svg?seed=Sergio%20Navarro','Espanha',34,'GOL',62,38,25,44,28,67,58,0.5,false),
('Sven Bakker','https://api.dicebear.com/9.x/avataaars/svg?seed=Sven%20Bakker','Holanda',28,'GOL',85,63,39,73,49,84,83,26,false),
('Kelechi Eze','https://api.dicebear.com/9.x/avataaars/svg?seed=Kelechi%20Eze','Nigéria',31,'GOL',74,47,30,56,39,74,71,7,false),
('Callum Sutton','https://api.dicebear.com/9.x/avataaars/svg?seed=Callum%20Sutton','Inglaterra',18,'GOL',64,36,25,51,30,65,62,0.5,false),
('Gabriel Campos','https://api.dicebear.com/9.x/avataaars/svg?seed=Gabriel%20Campos','Brasil',21,'GOL',62,39,25,48,28,63,58,0.5,false),
('Maxime Dubois','https://api.dicebear.com/9.x/avataaars/svg?seed=Maxime%20Dubois','França',18,'GOL',69,41,26,50,35,73,60,2.5,false),
('Marko Perišić','https://api.dicebear.com/9.x/avataaars/svg?seed=Marko%20Peri%C5%A1i%C4%87','Croácia',27,'GOL',82,55,40,69,48,87,76,20,false),
('Davi Rocha','https://api.dicebear.com/9.x/avataaars/svg?seed=Davi%20Rocha','Brasil',18,'GOL',68,41,25,50,36,73,60,2,false),
('Ren Tanaka','https://api.dicebear.com/9.x/avataaars/svg?seed=Ren%20Tanaka','Japão',34,'GOL',84,59,36,66,52,87,78,24,false),
('Hugo Moreau','https://api.dicebear.com/9.x/avataaars/svg?seed=Hugo%20Moreau','França',32,'GOL',78,55,35,60,46,80,69,12.5,false),
('Caio Teixeira','https://api.dicebear.com/9.x/avataaars/svg?seed=Caio%20Teixeira','Brasil',28,'GOL',62,36,25,45,27,64,57,0.5,false),
('Haruto Matsuda','https://api.dicebear.com/9.x/avataaars/svg?seed=Haruto%20Matsuda','Japão',28,'GOL',82,54,38,66,49,89,74,20,false),
('Rafael Pereira','https://api.dicebear.com/9.x/avataaars/svg?seed=Rafael%20Pereira','Brasil',24,'GOL',84,63,42,72,48,83,78,24,false),
('Diego Ribeiro','https://api.dicebear.com/9.x/avataaars/svg?seed=Diego%20Ribeiro','Brasil',29,'GOL',68,47,25,55,32,71,65,2,false),
('Felix Becker','https://api.dicebear.com/9.x/avataaars/svg?seed=Felix%20Becker','Alemanha',19,'GOL',72,48,27,57,33,79,67,5,false),
('Renan Costa','https://api.dicebear.com/9.x/avataaars/svg?seed=Renan%20Costa','Brasil',20,'ZAG',70,62,41,60,51,76,76,3,false),
('Matheus Pereira','https://api.dicebear.com/9.x/avataaars/svg?seed=Matheus%20Pereira','Brasil',23,'ZAG',61,56,38,51,44,65,69,0.5,false),
('Murilo Moreira','https://api.dicebear.com/9.x/avataaars/svg?seed=Murilo%20Moreira','Brasil',27,'ZAG',64,58,38,57,45,72,68,0.5,false),
('Hugo Ibáñez','https://api.dicebear.com/9.x/avataaars/svg?seed=Hugo%20Ib%C3%A1%C3%B1ez','Espanha',29,'ZAG',73,64,49,63,52,74,75,6,false),
('Jonas Hartmann','https://api.dicebear.com/9.x/avataaars/svg?seed=Jonas%20Hartmann','Alemanha',20,'ZAG',73,62,51,66,52,76,78,6,false),
('Caio Souza','https://api.dicebear.com/9.x/avataaars/svg?seed=Caio%20Souza','Brasil',21,'ZAG',74,65,52,63,53,81,78,7,false),
('Bruno Teixeira','https://api.dicebear.com/9.x/avataaars/svg?seed=Bruno%20Teixeira','Brasil',20,'ZAG',63,51,37,57,48,69,70,0.5,false),
('Yago Campos','https://api.dicebear.com/9.x/avataaars/svg?seed=Yago%20Campos','Brasil',21,'ZAG',67,57,44,61,47,70,73,1,false),
('Diego Campos','https://api.dicebear.com/9.x/avataaars/svg?seed=Diego%20Campos','Brasil',34,'ZAG',72,61,44,61,52,81,74,5,false),
('Antoine Girard','https://api.dicebear.com/9.x/avataaars/svg?seed=Antoine%20Girard','França',21,'ZAG',68,63,45,57,46,75,69,2,false),
('Luka Kovačić','https://api.dicebear.com/9.x/avataaars/svg?seed=Luka%20Kova%C4%8Di%C4%87','Croácia',20,'ZAG',71,64,49,60,53,79,72,4,false),
('Caio Silva','https://api.dicebear.com/9.x/avataaars/svg?seed=Caio%20Silva','Brasil',19,'ZAG',64,60,37,55,44,72,69,0.5,false),
('Álvaro Castillo','https://api.dicebear.com/9.x/avataaars/svg?seed=%C3%81lvaro%20Castillo','Espanha',24,'ZAG',81,72,53,74,62,88,85,18,false),
('Maxime Girard','https://api.dicebear.com/9.x/avataaars/svg?seed=Maxime%20Girard','França',26,'ZAG',64,54,42,55,43,67,65,0.5,false),
('Pedro Nunes','https://api.dicebear.com/9.x/avataaars/svg?seed=Pedro%20Nunes','Brasil',23,'ZAG',66,60,37,56,46,67,70,1,false),
('Leon Müller','https://api.dicebear.com/9.x/avataaars/svg?seed=Leon%20M%C3%BCller','Alemanha',27,'ZAG',67,62,43,54,51,70,67,1,false),
('Renan Barbosa','https://api.dicebear.com/9.x/avataaars/svg?seed=Renan%20Barbosa','Brasil',28,'ZAG',74,68,50,68,58,83,74,7,false),
('Federico Conti','https://api.dicebear.com/9.x/avataaars/svg?seed=Federico%20Conti','Itália',33,'ZAG',76,72,48,68,58,84,79,9.5,false),
('Renan Moreira','https://api.dicebear.com/9.x/avataaars/svg?seed=Renan%20Moreira','Brasil',34,'ZAG',80,69,52,69,64,81,86,16,false),
('Marcos Ibáñez','https://api.dicebear.com/9.x/avataaars/svg?seed=Marcos%20Ib%C3%A1%C3%B1ez','Espanha',22,'ZAG',69,59,47,62,54,73,74,2.5,false),
('Ezequiel Gómez','https://api.dicebear.com/9.x/avataaars/svg?seed=Ezequiel%20G%C3%B3mez','Argentina',25,'ZAG',75,65,49,67,58,83,78,8.5,false),
('Emeka Okafor','https://api.dicebear.com/9.x/avataaars/svg?seed=Emeka%20Okafor','Nigéria',31,'ZAG',69,60,41,56,54,77,73,2.5,false),
('Leandro Silva','https://api.dicebear.com/9.x/avataaars/svg?seed=Leandro%20Silva','Brasil',32,'ZAG',71,64,47,64,51,73,78,4,false),
('Théo Girard','https://api.dicebear.com/9.x/avataaars/svg?seed=Th%C3%A9o%20Girard','França',25,'ZAG',64,56,39,53,48,71,71,0.5,false),
('Domagoj Perišić','https://api.dicebear.com/9.x/avataaars/svg?seed=Domagoj%20Peri%C5%A1i%C4%87','Croácia',35,'ZAG',77,69,49,67,59,82,85,11,false),
('Haruto Tanaka','https://api.dicebear.com/9.x/avataaars/svg?seed=Haruto%20Tanaka','Japão',20,'ZAG',72,61,44,66,54,75,78,5,false),
('Martín Olivera','https://api.dicebear.com/9.x/avataaars/svg?seed=Mart%C3%ADn%20Olivera','Uruguai',28,'ZAG',84,79,58,74,65,87,91,24,false),
('Franco Gómez','https://api.dicebear.com/9.x/avataaars/svg?seed=Franco%20G%C3%B3mez','Argentina',27,'ZAG',82,73,55,72,62,87,82,20,false),
('Ousmane Ndiaye','https://api.dicebear.com/9.x/avataaars/svg?seed=Ousmane%20Ndiaye','Senegal',23,'ZAG',77,67,52,70,60,84,83,11,false),
('Julián Acosta','https://api.dicebear.com/9.x/avataaars/svg?seed=Juli%C3%A1n%20Acosta','Argentina',24,'ZAG',82,74,61,74,62,84,82,20,false),
('Gabriel Moreira','https://api.dicebear.com/9.x/avataaars/svg?seed=Gabriel%20Moreira','Brasil',22,'ZAG',72,62,48,58,56,79,78,5,false),
('Luka Babić','https://api.dicebear.com/9.x/avataaars/svg?seed=Luka%20Babi%C4%87','Croácia',20,'ZAG',62,51,35,49,41,67,63,0.5,false),
('Sebastián Mejía','https://api.dicebear.com/9.x/avataaars/svg?seed=Sebasti%C3%A1n%20Mej%C3%ADa','Colômbia',32,'ZAG',71,66,45,65,49,78,76,4,false),
('Tim Brandt','https://api.dicebear.com/9.x/avataaars/svg?seed=Tim%20Brandt','Alemanha',21,'ZAG',67,59,41,56,48,74,72,1,false),
('Rafael Costa','https://api.dicebear.com/9.x/avataaars/svg?seed=Rafael%20Costa','Brasil',23,'ZAG',69,62,42,61,51,77,72,2.5,false),
('Adrián Vega','https://api.dicebear.com/9.x/avataaars/svg?seed=Adri%C3%A1n%20Vega','Espanha',25,'ZAG',89,81,67,76,70,95,93,36,false),
('Rodrigo Techera','https://api.dicebear.com/9.x/avataaars/svg?seed=Rodrigo%20Techera','Uruguai',25,'ZAG',82,73,57,72,64,90,84,20,false),
('Pablo Vega','https://api.dicebear.com/9.x/avataaars/svg?seed=Pablo%20Vega','Espanha',25,'ZAG',70,62,45,58,55,73,74,3,false),
('Renan Moura','https://api.dicebear.com/9.x/avataaars/svg?seed=Renan%20Moura','Brasil',26,'ZAG',75,66,48,64,60,76,77,8.5,false),
('Felipe Teixeira','https://api.dicebear.com/9.x/avataaars/svg?seed=Felipe%20Teixeira','Brasil',24,'ZAG',67,59,39,55,48,69,73,1,false),
('Ivan Horvat','https://api.dicebear.com/9.x/avataaars/svg?seed=Ivan%20Horvat','Croácia',28,'LAT',71,71,54,65,62,65,67,4,false),
('Camilo Valencia','https://api.dicebear.com/9.x/avataaars/svg?seed=Camilo%20Valencia','Colômbia',25,'LAT',87,93,68,86,83,85,85,31,false),
('Franco Paredes','https://api.dicebear.com/9.x/avataaars/svg?seed=Franco%20Paredes','Argentina',22,'LAT',81,87,62,77,73,75,80,18,false),
('Emeka Adeyemi','https://api.dicebear.com/9.x/avataaars/svg?seed=Emeka%20Adeyemi','Nigéria',22,'LAT',85,86,65,79,80,85,82,26,false),
('Pedro Rocha','https://api.dicebear.com/9.x/avataaars/svg?seed=Pedro%20Rocha','Brasil',34,'LAT',85,91,64,80,83,81,84,26,false),
('Diego Silva','https://api.dicebear.com/9.x/avataaars/svg?seed=Diego%20Silva','Brasil',30,'LAT',83,84,65,78,73,82,81,22,false),
('Jonas Krüger','https://api.dicebear.com/9.x/avataaars/svg?seed=Jonas%20Kr%C3%BCger','Alemanha',26,'LAT',70,77,50,65,62,65,68,3,false),
('Tim Keller','https://api.dicebear.com/9.x/avataaars/svg?seed=Tim%20Keller','Alemanha',25,'LAT',77,81,63,75,68,71,74,11,false),
('Felix Krüger','https://api.dicebear.com/9.x/avataaars/svg?seed=Felix%20Kr%C3%BCger','Alemanha',19,'LAT',73,76,56,72,64,66,70,6,false),
('André Pinto','https://api.dicebear.com/9.x/avataaars/svg?seed=Andr%C3%A9%20Pinto','Portugal',24,'LAT',77,84,59,70,68,76,78,11,false),
('Wesley Ribeiro','https://api.dicebear.com/9.x/avataaars/svg?seed=Wesley%20Ribeiro','Brasil',25,'LAT',78,78,64,73,75,77,74,12.5,false),
('Pedro Lima','https://api.dicebear.com/9.x/avataaars/svg?seed=Pedro%20Lima','Brasil',34,'LAT',68,73,47,65,65,61,69,2,false),
('Lukas Hartmann','https://api.dicebear.com/9.x/avataaars/svg?seed=Lukas%20Hartmann','Alemanha',31,'LAT',66,71,51,59,62,65,66,1,false),
('Agustín Ibarra','https://api.dicebear.com/9.x/avataaars/svg?seed=Agust%C3%ADn%20Ibarra','Argentina',23,'LAT',81,88,66,81,78,77,83,18,false),
('Mamadou Diop','https://api.dicebear.com/9.x/avataaars/svg?seed=Mamadou%20Diop','Senegal',23,'LAT',68,73,51,68,65,64,69,2,false),
('Matheus Barbosa','https://api.dicebear.com/9.x/avataaars/svg?seed=Matheus%20Barbosa','Brasil',25,'LAT',73,80,58,65,68,66,73,6,false),
('Federico Viera','https://api.dicebear.com/9.x/avataaars/svg?seed=Federico%20Viera','Uruguai',24,'LAT',73,81,57,71,71,74,76,6,false),
('Nathan Teixeira','https://api.dicebear.com/9.x/avataaars/svg?seed=Nathan%20Teixeira','Brasil',33,'LAT',77,84,57,72,69,76,80,11,false),
('Hugo Girard','https://api.dicebear.com/9.x/avataaars/svg?seed=Hugo%20Girard','França',34,'LAT',79,81,63,72,71,77,78,14.5,false),
('Felipe Costa','https://api.dicebear.com/9.x/avataaars/svg?seed=Felipe%20Costa','Brasil',20,'LAT',61,64,46,53,56,58,62,0.5,false),
('Cheikh Ndiaye','https://api.dicebear.com/9.x/avataaars/svg?seed=Cheikh%20Ndiaye','Senegal',29,'LAT',76,80,58,73,68,77,73,9.5,false),
('Camilo Mejía','https://api.dicebear.com/9.x/avataaars/svg?seed=Camilo%20Mej%C3%ADa','Colômbia',27,'LAT',75,79,61,69,68,72,77,8.5,false),
('Matteo Greco','https://api.dicebear.com/9.x/avataaars/svg?seed=Matteo%20Greco','Itália',34,'LAT',76,80,59,69,67,71,76,9.5,false),
('Oliver Sutton','https://api.dicebear.com/9.x/avataaars/svg?seed=Oliver%20Sutton','Inglaterra',18,'LAT',67,67,48,61,64,64,70,1,false),
('Pablo Marín','https://api.dicebear.com/9.x/avataaars/svg?seed=Pablo%20Mar%C3%ADn','Espanha',29,'LAT',64,67,45,59,56,63,63,0.5,false),
('Felipe Pereira','https://api.dicebear.com/9.x/avataaars/svg?seed=Felipe%20Pereira','Brasil',32,'LAT',80,81,61,76,71,74,78,16,false),
('Hugo Castillo','https://api.dicebear.com/9.x/avataaars/svg?seed=Hugo%20Castillo','Espanha',23,'LAT',70,72,49,66,67,70,71,3,false),
('Franco Ibarra','https://api.dicebear.com/9.x/avataaars/svg?seed=Franco%20Ibarra','Argentina',19,'LAT',64,67,44,63,61,60,65,0.5,false),
('Igor Teixeira','https://api.dicebear.com/9.x/avataaars/svg?seed=Igor%20Teixeira','Brasil',34,'LAT',69,76,52,68,59,66,69,2.5,false),
('Lukas Krüger','https://api.dicebear.com/9.x/avataaars/svg?seed=Lukas%20Kr%C3%BCger','Alemanha',22,'LAT',78,79,57,71,73,77,80,12.5,false),
('Bruno Moura','https://api.dicebear.com/9.x/avataaars/svg?seed=Bruno%20Moura','Brasil',27,'LAT',77,80,57,73,71,77,78,11,false),
('Nicolás Fernández','https://api.dicebear.com/9.x/avataaars/svg?seed=Nicol%C3%A1s%20Fern%C3%A1ndez','Argentina',35,'LAT',72,78,55,67,65,70,69,5,false),
('Haruto Hayashi','https://api.dicebear.com/9.x/avataaars/svg?seed=Haruto%20Hayashi','Japão',21,'VOL',63,60,45,62,52,64,71,0.5,false),
('Reece Bennett','https://api.dicebear.com/9.x/avataaars/svg?seed=Reece%20Bennett','Inglaterra',24,'VOL',87,79,75,91,76,94,90,31,false),
('Martín Techera','https://api.dicebear.com/9.x/avataaars/svg?seed=Mart%C3%ADn%20Techera','Uruguai',19,'VOL',76,71,58,75,66,76,77,9.5,false),
('Ayo Balogun','https://api.dicebear.com/9.x/avataaars/svg?seed=Ayo%20Balogun','Nigéria',31,'VOL',76,71,65,77,65,80,79,9.5,false),
('Domagoj Babić','https://api.dicebear.com/9.x/avataaars/svg?seed=Domagoj%20Babi%C4%87','Croácia',25,'VOL',81,78,70,79,74,83,86,18,false),
('Murilo Teixeira','https://api.dicebear.com/9.x/avataaars/svg?seed=Murilo%20Teixeira','Brasil',29,'VOL',72,64,60,75,67,77,76,5,false),
('Renan Teixeira','https://api.dicebear.com/9.x/avataaars/svg?seed=Renan%20Teixeira','Brasil',22,'VOL',72,64,59,77,60,74,75,5,false),
('Matías Gómez','https://api.dicebear.com/9.x/avataaars/svg?seed=Mat%C3%ADas%20G%C3%B3mez','Argentina',19,'VOL',61,55,46,64,54,62,66,0.5,false),
('Tiago Matos','https://api.dicebear.com/9.x/avataaars/svg?seed=Tiago%20Matos','Portugal',25,'VOL',76,69,57,76,66,81,81,9.5,false),
('Ruben Visser','https://api.dicebear.com/9.x/avataaars/svg?seed=Ruben%20Visser','Holanda',22,'VOL',75,72,62,78,66,81,77,8.5,false),
('Diego Teixeira','https://api.dicebear.com/9.x/avataaars/svg?seed=Diego%20Teixeira','Brasil',28,'VOL',78,73,64,79,69,80,84,12.5,false),
('Hugo Vega','https://api.dicebear.com/9.x/avataaars/svg?seed=Hugo%20Vega','Espanha',27,'VOL',77,75,59,79,72,80,78,11,false),
('Cheikh Fall','https://api.dicebear.com/9.x/avataaars/svg?seed=Cheikh%20Fall','Senegal',25,'VOL',86,85,70,91,75,93,91,28.5,false),
('Emeka Balogun','https://api.dicebear.com/9.x/avataaars/svg?seed=Emeka%20Balogun','Nigéria',22,'VOL',69,65,51,74,57,75,73,2.5,false),
('Jules Dubois','https://api.dicebear.com/9.x/avataaars/svg?seed=Jules%20Dubois','França',23,'VOL',67,66,49,65,61,69,69,1,false),
('Sora Tanaka','https://api.dicebear.com/9.x/avataaars/svg?seed=Sora%20Tanaka','Japão',25,'VOL',61,54,49,63,57,66,63,0.5,false),
('Leon Becker','https://api.dicebear.com/9.x/avataaars/svg?seed=Leon%20Becker','Alemanha',18,'VOL',62,56,49,62,55,69,64,0.5,false),
('Matheus Moreira','https://api.dicebear.com/9.x/avataaars/svg?seed=Matheus%20Moreira','Brasil',25,'VOL',70,66,53,70,64,71,75,3,false),
('Diego Costa','https://api.dicebear.com/9.x/avataaars/svg?seed=Diego%20Costa','Brasil',21,'VOL',75,73,64,75,64,74,83,8.5,false),
('Nuno Carvalho','https://api.dicebear.com/9.x/avataaars/svg?seed=Nuno%20Carvalho','Portugal',21,'VOL',60,59,45,63,50,63,64,0.5,false),
('Haruto Kobayashi','https://api.dicebear.com/9.x/avataaars/svg?seed=Haruto%20Kobayashi','Japão',27,'VOL',63,57,49,64,52,62,68,0.5,false),
('Ayo Nwosu','https://api.dicebear.com/9.x/avataaars/svg?seed=Ayo%20Nwosu','Nigéria',32,'VOL',81,73,67,83,71,84,86,18,false),
('Matteo Bianchi','https://api.dicebear.com/9.x/avataaars/svg?seed=Matteo%20Bianchi','Itália',19,'VOL',72,65,60,74,65,73,73,5,false),
('Luka Horvat','https://api.dicebear.com/9.x/avataaars/svg?seed=Luka%20Horvat','Croácia',34,'VOL',77,74,62,76,71,82,85,11,false),
('Ousmane Diop','https://api.dicebear.com/9.x/avataaars/svg?seed=Ousmane%20Diop','Senegal',25,'VOL',84,78,68,89,74,87,86,24,false),
('Davi Silva','https://api.dicebear.com/9.x/avataaars/svg?seed=Davi%20Silva','Brasil',30,'VOL',72,69,59,77,65,78,78,5,false),
('Nathan Barbosa','https://api.dicebear.com/9.x/avataaars/svg?seed=Nathan%20Barbosa','Brasil',27,'VOL',77,70,66,76,71,80,81,11,false),
('Santiago Ledesma','https://api.dicebear.com/9.x/avataaars/svg?seed=Santiago%20Ledesma','Argentina',21,'VOL',86,84,68,87,77,93,90,28.5,false),
('Renan Almeida','https://api.dicebear.com/9.x/avataaars/svg?seed=Renan%20Almeida','Brasil',27,'MEI',72,72,64,75,77,57,68,5,false),
('Álvaro Marín','https://api.dicebear.com/9.x/avataaars/svg?seed=%C3%81lvaro%20Mar%C3%ADn','Espanha',21,'MEI',64,58,55,66,69,49,63,0.5,false),
('Reece Sutton','https://api.dicebear.com/9.x/avataaars/svg?seed=Reece%20Sutton','Inglaterra',27,'MEI',67,61,59,69,72,59,63,1,false),
('Bram Visser','https://api.dicebear.com/9.x/avataaars/svg?seed=Bram%20Visser','Holanda',22,'MEI',61,55,52,63,61,50,60,0.5,false),
('Lukas Brandt','https://api.dicebear.com/9.x/avataaars/svg?seed=Lukas%20Brandt','Alemanha',25,'MEI',62,61,55,69,62,48,60,0.5,false),
('Rafael Almeida','https://api.dicebear.com/9.x/avataaars/svg?seed=Rafael%20Almeida','Brasil',23,'MEI',65,66,57,71,64,55,60,0.5,false),
('Rodrigo Cabrera','https://api.dicebear.com/9.x/avataaars/svg?seed=Rodrigo%20Cabrera','Uruguai',18,'MEI',74,69,69,76,76,60,74,7,false),
('Matías Paredes','https://api.dicebear.com/9.x/avataaars/svg?seed=Mat%C3%ADas%20Paredes','Argentina',26,'MEI',79,80,76,84,81,71,76,14.5,false),
('Callum Fletcher','https://api.dicebear.com/9.x/avataaars/svg?seed=Callum%20Fletcher','Inglaterra',27,'MEI',83,84,78,86,85,72,80,22,false),
('Chidi Adeyemi','https://api.dicebear.com/9.x/avataaars/svg?seed=Chidi%20Adeyemi','Nigéria',18,'MEI',64,61,54,66,68,49,64,0.5,false),
('Iván Marín','https://api.dicebear.com/9.x/avataaars/svg?seed=Iv%C3%A1n%20Mar%C3%ADn','Espanha',21,'MEI',88,86,81,96,89,78,83,33.5,false),
('Louis Girard','https://api.dicebear.com/9.x/avataaars/svg?seed=Louis%20Girard','França',25,'MEI',74,68,72,76,77,64,70,7,false),
('Antoine Dubois','https://api.dicebear.com/9.x/avataaars/svg?seed=Antoine%20Dubois','França',33,'MEI',68,68,59,74,68,53,61,2,false),
('Sebastián Valencia','https://api.dicebear.com/9.x/avataaars/svg?seed=Sebasti%C3%A1n%20Valencia','Colômbia',35,'MEI',89,89,86,96,96,75,83,36,false),
('Luca Bianchi','https://api.dicebear.com/9.x/avataaars/svg?seed=Luca%20Bianchi','Itália',29,'MEI',78,75,75,86,77,68,76,12.5,false),
('Felix Keller','https://api.dicebear.com/9.x/avataaars/svg?seed=Felix%20Keller','Alemanha',34,'MEI',67,62,61,74,74,53,60,1,false),
('Hugo Fontaine','https://api.dicebear.com/9.x/avataaars/svg?seed=Hugo%20Fontaine','França',29,'MEI',78,78,74,86,84,63,70,12.5,false),
('Adrián Cano','https://api.dicebear.com/9.x/avataaars/svg?seed=Adri%C3%A1n%20Cano','Espanha',24,'MEI',75,76,66,80,80,59,73,8.5,false),
('Kaito Matsuda','https://api.dicebear.com/9.x/avataaars/svg?seed=Kaito%20Matsuda','Japão',25,'MEI',82,78,72,84,88,72,79,20,false),
('Gonzalo Pereyra','https://api.dicebear.com/9.x/avataaars/svg?seed=Gonzalo%20Pereyra','Uruguai',31,'MEI',63,65,54,64,67,48,58,0.5,false),
('Marcos Vega','https://api.dicebear.com/9.x/avataaars/svg?seed=Marcos%20Vega','Espanha',31,'MEI',73,72,66,77,75,58,66,6,false),
('Emeka Nwosu','https://api.dicebear.com/9.x/avataaars/svg?seed=Emeka%20Nwosu','Nigéria',35,'MEI',76,73,68,81,80,63,71,9.5,false),
('Marko Kovačić','https://api.dicebear.com/9.x/avataaars/svg?seed=Marko%20Kova%C4%8Di%C4%87','Croácia',20,'MEI',84,85,77,86,87,71,83,24,false),
('Pablo Ibáñez','https://api.dicebear.com/9.x/avataaars/svg?seed=Pablo%20Ib%C3%A1%C3%B1ez','Espanha',20,'MEI',62,57,56,70,68,52,57,0.5,false),
('Maximiliano Pereyra','https://api.dicebear.com/9.x/avataaars/svg?seed=Maximiliano%20Pereyra','Uruguai',31,'MEI',68,67,60,74,67,53,65,2,false),
('Ren Kobayashi','https://api.dicebear.com/9.x/avataaars/svg?seed=Ren%20Kobayashi','Japão',25,'MEI',88,86,80,95,94,75,82,33.5,false),
('Bruno Silva','https://api.dicebear.com/9.x/avataaars/svg?seed=Bruno%20Silva','Brasil',24,'MEI',76,74,71,78,77,68,75,9.5,false),
('Leon Brandt','https://api.dicebear.com/9.x/avataaars/svg?seed=Leon%20Brandt','Alemanha',19,'MEI',66,68,62,73,71,51,59,1,false),
('Iván Ibáñez','https://api.dicebear.com/9.x/avataaars/svg?seed=Iv%C3%A1n%20Ib%C3%A1%C3%B1ez','Espanha',22,'MEI',77,78,72,83,78,69,71,11,false),
('Gabriel Barbosa','https://api.dicebear.com/9.x/avataaars/svg?seed=Gabriel%20Barbosa','Brasil',20,'MEI',71,68,63,75,72,61,70,4,false),
('Davi Barbosa','https://api.dicebear.com/9.x/avataaars/svg?seed=Davi%20Barbosa','Brasil',30,'MEI',85,83,79,87,87,74,77,26,false),
('Davi Cardoso','https://api.dicebear.com/9.x/avataaars/svg?seed=Davi%20Cardoso','Brasil',21,'MEI',81,82,77,84,85,65,78,18,false),
('Vitor Campos','https://api.dicebear.com/9.x/avataaars/svg?seed=Vitor%20Campos','Brasil',35,'MEI',77,71,74,85,79,68,74,11,false),
('Ezequiel Molina','https://api.dicebear.com/9.x/avataaars/svg?seed=Ezequiel%20Molina','Argentina',22,'MEI',75,70,72,77,79,67,71,8.5,false),
('Kaito Hayashi','https://api.dicebear.com/9.x/avataaars/svg?seed=Kaito%20Hayashi','Japão',19,'MEI',62,61,59,64,67,52,54,0.5,false),
('Wesley Nunes','https://api.dicebear.com/9.x/avataaars/svg?seed=Wesley%20Nunes','Brasil',29,'MEI',73,70,66,78,73,64,72,6,false),
('Sergio Marín','https://api.dicebear.com/9.x/avataaars/svg?seed=Sergio%20Mar%C3%ADn','Espanha',30,'MEI',77,77,73,79,77,62,74,11,false),
('Diego Lima','https://api.dicebear.com/9.x/avataaars/svg?seed=Diego%20Lima','Brasil',30,'MEI',88,88,81,90,89,73,85,33.5,false),
('Yago Moura','https://api.dicebear.com/9.x/avataaars/svg?seed=Yago%20Moura','Brasil',26,'MEI',79,81,75,81,82,64,75,14.5,false),
('Maximiliano Viera','https://api.dicebear.com/9.x/avataaars/svg?seed=Maximiliano%20Viera','Uruguai',34,'MEI',88,84,78,93,93,73,81,33.5,false),
('Vitor Ribeiro','https://api.dicebear.com/9.x/avataaars/svg?seed=Vitor%20Ribeiro','Brasil',30,'PON',76,84,76,71,79,48,67,9.5,false),
('Franco Benítez','https://api.dicebear.com/9.x/avataaars/svg?seed=Franco%20Ben%C3%ADtez','Argentina',33,'PON',82,87,81,78,85,60,70,20,false),
('Bram van Dijk','https://api.dicebear.com/9.x/avataaars/svg?seed=Bram%20van%20Dijk','Holanda',19,'PON',79,84,80,77,89,57,74,14.5,false),
('Otávio Rocha','https://api.dicebear.com/9.x/avataaars/svg?seed=Ot%C3%A1vio%20Rocha','Brasil',33,'PON',76,84,73,79,85,48,71,9.5,false),
('Caio Lima','https://api.dicebear.com/9.x/avataaars/svg?seed=Caio%20Lima','Brasil',33,'PON',62,67,60,63,65,35,56,0.5,false),
('Cheikh Diop','https://api.dicebear.com/9.x/avataaars/svg?seed=Cheikh%20Diop','Senegal',21,'PON',79,89,79,82,89,52,70,14.5,false),
('Igor Ribeiro','https://api.dicebear.com/9.x/avataaars/svg?seed=Igor%20Ribeiro','Brasil',19,'PON',70,80,65,69,75,42,61,3,false),
('Hugo Cano','https://api.dicebear.com/9.x/avataaars/svg?seed=Hugo%20Cano','Espanha',26,'PON',73,79,67,72,80,44,64,6,false),
('Igor Lima','https://api.dicebear.com/9.x/avataaars/svg?seed=Igor%20Lima','Brasil',19,'PON',74,82,72,76,83,46,63,7,false),
('Rúben Mendes','https://api.dicebear.com/9.x/avataaars/svg?seed=R%C3%BAben%20Mendes','Portugal',21,'PON',71,80,69,69,80,45,63,4,false),
('Kelechi Nwosu','https://api.dicebear.com/9.x/avataaars/svg?seed=Kelechi%20Nwosu','Nigéria',23,'PON',77,88,72,75,87,50,71,11,false),
('Vitor Nunes','https://api.dicebear.com/9.x/avataaars/svg?seed=Vitor%20Nunes','Brasil',21,'PON',84,95,80,81,90,59,73,24,false),
('Pedro Souza','https://api.dicebear.com/9.x/avataaars/svg?seed=Pedro%20Souza','Brasil',32,'PON',72,81,67,75,82,48,64,5,false),
('Alessio Rossi','https://api.dicebear.com/9.x/avataaars/svg?seed=Alessio%20Rossi','Itália',29,'PON',74,85,75,74,83,50,67,7,false),
('Gabriel Moura','https://api.dicebear.com/9.x/avataaars/svg?seed=Gabriel%20Moura','Brasil',30,'PON',79,91,77,76,82,56,74,14.5,false),
('Chidi Okafor','https://api.dicebear.com/9.x/avataaars/svg?seed=Chidi%20Okafor','Nigéria',28,'PON',73,81,69,69,79,46,65,6,false),
('Sebastián Cuesta','https://api.dicebear.com/9.x/avataaars/svg?seed=Sebasti%C3%A1n%20Cuesta','Colômbia',25,'PON',61,67,60,61,67,36,52,0.5,false),
('Kaito Kobayashi','https://api.dicebear.com/9.x/avataaars/svg?seed=Kaito%20Kobayashi','Japão',22,'PON',69,73,70,67,78,40,59,2.5,false),
('Davi Lima','https://api.dicebear.com/9.x/avataaars/svg?seed=Davi%20Lima','Brasil',23,'PON',62,73,60,63,68,37,55,0.5,false),
('Rafael Cardoso','https://api.dicebear.com/9.x/avataaars/svg?seed=Rafael%20Cardoso','Brasil',18,'PON',65,76,62,68,75,40,56,0.5,false),
('Harry Walker','https://api.dicebear.com/9.x/avataaars/svg?seed=Harry%20Walker','Inglaterra',22,'PON',62,73,62,63,71,35,54,0.5,false),
('Cheikh Sarr','https://api.dicebear.com/9.x/avataaars/svg?seed=Cheikh%20Sarr','Senegal',30,'PON',86,96,80,87,97,59,82,28.5,false),
('Alessio Bianchi','https://api.dicebear.com/9.x/avataaars/svg?seed=Alessio%20Bianchi','Itália',21,'PON',77,85,77,73,82,53,66,11,false),
('Maximiliano Olivera','https://api.dicebear.com/9.x/avataaars/svg?seed=Maximiliano%20Olivera','Uruguai',31,'PON',61,66,60,60,72,37,57,0.5,false),
('Nuno Ferreira','https://api.dicebear.com/9.x/avataaars/svg?seed=Nuno%20Ferreira','Portugal',20,'PON',61,71,56,58,70,37,55,0.5,false),
('Thiago Campos','https://api.dicebear.com/9.x/avataaars/svg?seed=Thiago%20Campos','Brasil',30,'PON',63,67,60,65,74,35,58,0.5,false),
('Ren Hayashi','https://api.dicebear.com/9.x/avataaars/svg?seed=Ren%20Hayashi','Japão',24,'PON',76,86,71,71,81,51,66,9.5,false),
('Wesley Almeida','https://api.dicebear.com/9.x/avataaars/svg?seed=Wesley%20Almeida','Brasil',20,'PON',66,72,64,67,76,40,61,1,false),
('Diego Almeida','https://api.dicebear.com/9.x/avataaars/svg?seed=Diego%20Almeida','Brasil',35,'PON',72,84,67,69,82,46,68,5,false),
('Maximiliano Ibarra','https://api.dicebear.com/9.x/avataaars/svg?seed=Maximiliano%20Ibarra','Argentina',21,'PON',67,77,64,69,74,39,59,1,false),
('Adrián Navarro','https://api.dicebear.com/9.x/avataaars/svg?seed=Adri%C3%A1n%20Navarro','Espanha',27,'PON',73,85,74,74,82,51,64,6,false),
('Niklas Krüger','https://api.dicebear.com/9.x/avataaars/svg?seed=Niklas%20Kr%C3%BCger','Alemanha',23,'PON',83,93,78,86,89,58,78,22,false),
('Dani Ibáñez','https://api.dicebear.com/9.x/avataaars/svg?seed=Dani%20Ib%C3%A1%C3%B1ez','Espanha',22,'ATA',75,78,81,67,76,42,77,8.5,false),
('Emeka Eze','https://api.dicebear.com/9.x/avataaars/svg?seed=Emeka%20Eze','Nigéria',20,'ATA',75,74,81,63,73,48,77,8.5,false),
('Maximiliano Sosa','https://api.dicebear.com/9.x/avataaars/svg?seed=Maximiliano%20Sosa','Argentina',20,'ATA',65,68,68,60,66,38,65,0.5,false),
('Reece Fletcher','https://api.dicebear.com/9.x/avataaars/svg?seed=Reece%20Fletcher','Inglaterra',32,'ATA',75,80,79,65,79,41,76,8.5,false),
('Niklas Hartmann','https://api.dicebear.com/9.x/avataaars/svg?seed=Niklas%20Hartmann','Alemanha',27,'ATA',63,64,70,58,60,34,61,0.5,false),
('Idrissa Sarr','https://api.dicebear.com/9.x/avataaars/svg?seed=Idrissa%20Sarr','Senegal',18,'ATA',67,74,71,63,70,33,65,1,false),
('Yago Rocha','https://api.dicebear.com/9.x/avataaars/svg?seed=Yago%20Rocha','Brasil',19,'ATA',79,84,84,75,81,50,77,14.5,false),
('Gonzalo Olivera','https://api.dicebear.com/9.x/avataaars/svg?seed=Gonzalo%20Olivera','Uruguai',21,'ATA',63,64,73,58,64,36,61,0.5,false),
('Gonzalo Cabrera','https://api.dicebear.com/9.x/avataaars/svg?seed=Gonzalo%20Cabrera','Uruguai',25,'ATA',65,66,72,59,61,37,60,0.5,false),
('Jordan Barnes','https://api.dicebear.com/9.x/avataaars/svg?seed=Jordan%20Barnes','Inglaterra',26,'ATA',80,87,88,69,82,48,77,16,false),
('Igor Almeida','https://api.dicebear.com/9.x/avataaars/svg?seed=Igor%20Almeida','Brasil',32,'ATA',71,74,81,66,73,42,72,4,false),
('Juan Restrepo','https://api.dicebear.com/9.x/avataaars/svg?seed=Juan%20Restrepo','Colômbia',27,'ATA',79,80,84,73,78,47,78,14.5,false),
('Kylian Girard','https://api.dicebear.com/9.x/avataaars/svg?seed=Kylian%20Girard','França',33,'ATA',76,83,80,65,74,48,77,9.5,false),
('Otávio Moreira','https://api.dicebear.com/9.x/avataaars/svg?seed=Ot%C3%A1vio%20Moreira','Brasil',34,'ATA',73,74,80,61,75,43,70,6,false),
('Leandro Ribeiro','https://api.dicebear.com/9.x/avataaars/svg?seed=Leandro%20Ribeiro','Brasil',35,'ATA',76,82,80,65,76,48,70,9.5,false),
('Pablo Castillo','https://api.dicebear.com/9.x/avataaars/svg?seed=Pablo%20Castillo','Espanha',18,'ATA',72,75,80,61,68,43,71,5,false),
('Luka Perišić','https://api.dicebear.com/9.x/avataaars/svg?seed=Luka%20Peri%C5%A1i%C4%87','Croácia',19,'ATA',82,85,89,75,79,53,78,20,false),
('Andrés Quintero','https://api.dicebear.com/9.x/avataaars/svg?seed=Andr%C3%A9s%20Quintero','Colômbia',20,'ATA',71,75,81,67,75,42,67,4,false),
('Facundo Ibarra','https://api.dicebear.com/9.x/avataaars/svg?seed=Facundo%20Ibarra','Argentina',29,'ATA',83,86,90,78,87,51,78,22,false),
('Antoine Laurent','https://api.dicebear.com/9.x/avataaars/svg?seed=Antoine%20Laurent','França',21,'ATA',89,92,97,80,93,62,87,36,false),
('Bruno Souza','https://api.dicebear.com/9.x/avataaars/svg?seed=Bruno%20Souza','Brasil',23,'ATA',77,77,80,73,79,46,79,11,false),
('Marcos Cano','https://api.dicebear.com/9.x/avataaars/svg?seed=Marcos%20Cano','Espanha',29,'ATA',66,69,74,62,64,35,65,1,false),
('Murilo Cardoso','https://api.dicebear.com/9.x/avataaars/svg?seed=Murilo%20Cardoso','Brasil',23,'ATA',76,82,80,66,77,43,75,9.5,false),
('Tunde Nwosu','https://api.dicebear.com/9.x/avataaars/svg?seed=Tunde%20Nwosu','Nigéria',26,'ATA',75,78,81,69,76,47,73,8.5,false),
('Matheus Almeida','https://api.dicebear.com/9.x/avataaars/svg?seed=Matheus%20Almeida','Brasil',23,'ATA',85,84,93,76,86,55,80,26,false),
('Maxime Laurent','https://api.dicebear.com/9.x/avataaars/svg?seed=Maxime%20Laurent','França',19,'ATA',76,81,78,65,78,45,73,9.5,false),
('Camilo Restrepo','https://api.dicebear.com/9.x/avataaars/svg?seed=Camilo%20Restrepo','Colômbia',20,'ATA',69,76,77,60,67,37,68,2.5,false),
('Théo Lemaire','https://api.dicebear.com/9.x/avataaars/svg?seed=Th%C3%A9o%20Lemaire','França',32,'ATA',79,85,85,75,77,52,78,14.5,false),
('Théo Mercier','https://api.dicebear.com/9.x/avataaars/svg?seed=Th%C3%A9o%20Mercier','França',20,'ATA',81,88,86,74,78,49,79,18,false),
('Maximiliano Acosta','https://api.dicebear.com/9.x/avataaars/svg?seed=Maximiliano%20Acosta','Argentina',31,'ATA',76,77,81,69,77,43,74,9.5,false),
('Reece Walker','https://api.dicebear.com/9.x/avataaars/svg?seed=Reece%20Walker','Inglaterra',27,'ATA',83,90,86,77,82,53,79,22,false),
('Lukas Müller','https://api.dicebear.com/9.x/avataaars/svg?seed=Lukas%20M%C3%BCller','Alemanha',20,'ATA',64,68,71,56,63,30,64,0.5,false),
('Lucas Barbosa','https://api.dicebear.com/9.x/avataaars/svg?seed=Lucas%20Barbosa','Brasil',22,'ATA',64,63,72,57,66,34,60,0.5,false),
('Lautaro Acosta','https://api.dicebear.com/9.x/avataaars/svg?seed=Lautaro%20Acosta','Argentina',30,'ATA',65,69,68,56,67,36,62,0.5,false),
('Ayo Eze','https://api.dicebear.com/9.x/avataaars/svg?seed=Ayo%20Eze','Nigéria',24,'ATA',72,72,75,65,72,46,67,5,false),
('Marcos Navarro','https://api.dicebear.com/9.x/avataaars/svg?seed=Marcos%20Navarro','Espanha',18,'ATA',78,82,82,71,75,47,73,12.5,false);
