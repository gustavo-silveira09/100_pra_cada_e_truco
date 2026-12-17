# 100 Pra Cada + Truco Paulista — multiplayer online

Jogo de gerenciamento de futebol (leilão de jogadores → escalação → campeonato simulado) e **Truco Paulista** online (1x1 e 2x2),
com servidor multiplayer em **Supabase** (Auth + PostgreSQL + Realtime + Edge Functions). Frontend: **React + TypeScript + Tailwind**.

## Como funciona o servidor online (sem servidor próprio para manter)
| Peça | Onde roda | Responsabilidade |
|---|---|---|
| Supabase Auth | Supabase | E-mail/senha e Google; trigger cria o perfil |
| PostgreSQL + RLS | Supabase | Dados, permissões e **regras do leilão** (funções `SECURITY DEFINER`: `place_bid`, `close_lot`, `save_lineup`…) |
| Realtime | Supabase | Lances, saldos, compras, chat, partidas e truco chegam a todos em tempo real (`postgres_changes` + presence) |
| Edge Function `truco-action` | Supabase (Deno) | Servidor **autoritativo** do truco: baralho, mãos privadas, regras, pontuação |
| Edge Function `simulate-room` | Supabase (Deno) | Gera o campeonato e simula todas as partidas minuto a minuto |

Segurança: o cliente nunca grava saldo, lance, compra ou placar. Saldo só muda dentro de `finalize_lot` (lock de linha, `primary key (room_id, player_id)` impede
comprar o mesmo jogador duas vezes). As mãos do truco ficam em `truco_private` (sem policy) e cada jogador só lê a própria em `truco_hands` (RLS).
Estatísticas de perfil só são alteradas pelas Edge Functions (`revoke update` no cliente).

Por que sem Colyseus: Supabase Realtime + Edge Functions cobrem leilão e truco (turnos, sem simulação de física). Se um dia quiser partidas com tick contínuo, o
motor puro em `supabase/functions/_shared/` pode ser movido para uma sala Colyseus sem mudar o frontend.

## Passo a passo
1. **Crie um projeto** em https://supabase.com.
2. **Banco**: no *SQL Editor* rode, nesta ordem, `supabase/migrations/0001_schema.sql`, `0002_finish_room.sql`, `0003_ensure_profile.sql` e `supabase/seed.sql`
   (ou `supabase db push` + `psql < supabase/seed.sql`). O seed traz 257 jogadores (alguns reais com atributos aproximados, o resto fictício; fotos são avatares DiceBear de placeholder — troque `photo_url` quando tiver imagens).
3. **Auth**: *Authentication → Providers*: habilite *Email* e *Google* (crie um OAuth Client no Google Cloud; callback `https://SEU-PROJETO.supabase.co/auth/v1/callback`).
   Em *URL Configuration* coloque o domínio do Vercel e `http://localhost:5173` em *Redirect URLs*.
4. **Edge Functions**: `supabase login && supabase link --project-ref SEU-REF && supabase functions deploy truco-action simulate-room`
   (`SUPABASE_URL` e `SUPABASE_SERVICE_ROLE_KEY` já são injetadas pelo Supabase).
5. **Frontend**: `cp .env.example .env.local` (URL e anon key em *Project Settings → API*), `npm install`, `npm run dev`.
6. **Deploy**: importe o repositório no Vercel, defina `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY`. O `vercel.json` já faz o rewrite da SPA.

## Se aparecer tela de configuração, spinner infinito ou erro
O app mostra um **diagnóstico** na tela dizendo o que falta (variáveis `.env.local`, projeto pausado, migrations, seed). Causas mais comuns:
- `.env.local` ausente ou com nome errado das variáveis — precisam ser `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY`; **reinicie** o `npm run dev` depois de criar o arquivo (no Vercel, defina as variáveis e faça novo deploy).
- Migrations não rodadas (conta criada antes do banco): rode `0001`, `0002`, `0003` e o `seed.sql`; o perfil é criado automaticamente no próximo login.
- Erros de execução aparecem numa tela vermelha em vez de tela em branco.

## Fluxo do jogo
**100 Pra Cada** — criar sala (2–10 pessoas, pública/privada, código/link) → anfitrião inicia o leilão → cada jogador entra com R$ 100 mi; lance mínimo = valor inicial/maior lance + incremento;
nos últimos 5 s um lance reinicia o cronômetro para 8 s; ao zerar, o servidor fecha o lote (idempotente) → escalação (arrastar e soltar, 6 formações, capitão, cobradores, estratégia)
→ anfitrião inicia o campeonato (pontos corridos ou mata-mata) → todos assistem às partidas sincronizadas (narração, posse, finalizações, cartões, substituições, notas).

**Truco** — sala 1x1 ou 2x2 → anfitrião inicia quando a sala enche → vira/manilha (♣ zap > ♥ copas > ♠ espadas > ♦ ouros), truco/seis/nove/doze com contra-aumento, correr, mão de onze, mão de ferro, empates (embuchada), até 12 pontos.

## Testes (rodam sem instalar nada, Node 22+)
`npm test` — regras do truco (inclui 600 partidas aleatórias), simulador (média de gols, favorito vence mais, mata-mata sempre com vencedor, determinismo).
O fluxo do leilão em SQL foi validado num PostgreSQL 16 real (`tests/auction.sql` + `tests/reset-db.sh`, usam stubs do Supabase em `tests/supabase_stub.sql`).

## Limitações conhecidas / próximos passos
- O fechamento do lote é disparado pelos clientes quando o cronômetro zera (o servidor valida o horário). Se **todos** estiverem offline, o lote espera alguém voltar; para fechar sozinho, agende `pg_cron` chamando uma versão sem `is_member` de `close_lot`.
- A tabela e as estatísticas de perfil são gravadas no momento da simulação (um espectador técnico poderia ver o resultado antes da reprodução na aba *Network*).
- Truco: se um jogador desconectar, a mesa espera (ele reconecta pela lista "Minhas salas"). Falta um botão de "abandonar partida".
- Atributos dos jogadores reais são estimativas; edite `scripts/gen-seed.mjs` e rode `npm run seed`.
- O frontend foi escrito sem acesso à rede neste ambiente, então `npm install && npm run build` é o primeiro passo recomendado para pegar qualquer ajuste de tipos.
