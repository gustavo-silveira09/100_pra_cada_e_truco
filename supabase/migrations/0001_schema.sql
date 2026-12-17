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
