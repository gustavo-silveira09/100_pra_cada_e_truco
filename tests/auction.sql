\set ON_ERROR_STOP on
create or replace function try(q text) returns text language plpgsql as $f$ begin execute q; return 'SEM ERRO (inesperado)'; exception when others then return 'OK falhou: '||sqlerrm; end $f$;
insert into auth.users (id,email) values ('00000000-0000-0000-0000-000000000001','ana@x.com'),('00000000-0000-0000-0000-000000000002','bia@x.com'),('00000000-0000-0000-0000-000000000003','caio@x.com');
select username from profiles order by 1;
set request.uid = '00000000-0000-0000-0000-000000000001';
select code from create_room('Sala teste','cem_pra_cada',true,10,'{"timer":15}') \gset r_
select :'r_code' as code;
set request.uid = '00000000-0000-0000-0000-000000000002'; select id from join_room(:'r_code') \gset j_
set request.uid = '00000000-0000-0000-0000-000000000003'; select id from join_room(:'r_code') \gset j_
select user_id, seat, balance from room_players order by seat;
set request.uid = '00000000-0000-0000-0000-000000000001';
select start_auction(:'j_id');
select count(*) lots, count(*) filter (where status='active') active from auction_lots;
select id as lot, base_price from auction_lots where status='active' \gset l_
-- lance abaixo do mínimo deve falhar
select try(format('select place_bid(%L::uuid, 0.1)', :'l_lot'));
select place_bid(:'l_lot', :l_base_price + 1);
select try(format('select place_bid(%L::uuid, 40)', :'l_lot')) as mesmo_licitante;
set request.uid = '00000000-0000-0000-0000-000000000002';
select try(format('select place_bid(%L::uuid, 9999)', :'l_lot')) as saldo;
select place_bid(:'l_lot', :l_base_price + 5);
-- fecha antes do tempo deve falhar
select try(format('select close_lot(%L::uuid)', :'l_lot')) as cedo;
update auction_lots set ends_at = now() - interval '1 second' where id = :'l_lot';
select close_lot(:'l_lot'); select close_lot(:'l_lot'); -- idempotente
select status, winner = '00000000-0000-0000-0000-000000000002' as bia_ganhou, sold_price from auction_lots where id = :'l_lot';
select user_id, balance, spent from room_players order by seat;
select count(*) squad_rows from squad;
select count(*) filter (where status='active') active_now from auction_lots;
-- encerra tudo e valida escalação
set request.uid = '00000000-0000-0000-0000-000000000001';
select end_auction(:'j_id');
select status from rooms;
select count(*) lineups from lineups;
set request.uid = '00000000-0000-0000-0000-000000000002';
select player_id as pid from squad limit 1 \gset p_
select save_lineup(:'j_id','4-3-3', jsonb_build_array(:'p_pid',null,null,null,null,null,null,null,null,null,null), '[]', :'p_pid', null, null, 'ofensiva', false);
select try($q$select save_lineup((select id from rooms limit 1),'4-3-3', jsonb_build_array('00000000-0000-0000-0000-0000000000aa',null,null,null,null,null,null,null,null,null,null), '[]', null,null,null,'ofensiva',false)$q$) as jogador_alheio;
