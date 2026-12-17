-- Encerra a sala (anfitrião) depois que o campeonato terminou.
create or replace function finish_room(p_room uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from rooms where id = p_room and host_id = auth.uid() and status = 'matches') then raise exception 'Apenas o anfitrião pode encerrar a sala'; end if;
  if exists (select 1 from matches where room_id = p_room and starts_at + interval '110 seconds' > now()) then raise exception 'Ainda há partidas em andamento'; end if;
  update rooms set status = 'finished' where id = p_room;
end $$;
