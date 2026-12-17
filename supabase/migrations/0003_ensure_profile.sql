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
