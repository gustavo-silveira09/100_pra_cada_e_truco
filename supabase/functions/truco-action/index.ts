// Servidor autoritativo do Truco Paulista.
// O cliente envia apenas a intenção ({ roomId, type, ... }); as regras, o baralho e as mãos ficam aqui.
// Estado completo (com as mãos) em `truco_private` (sem policy => inacessível ao cliente);
// estado público em `truco_games` e a mão de cada jogador em `truco_hands` (RLS: só o dono lê).
import { admin, cors, HttpError, json, requireUser } from '../_shared/http.ts'
import { applyAction, dealHand, newGame, RuleError, teamOf, toPublic, type Action, type FullState } from '../_shared/truco.ts'

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  try {
    const db = admin()
    const user = await requireUser(req, db)
    const body = await req.json()
    const { roomId, type } = body as { roomId: string; type: string }

    const { data: room } = await db.from('rooms').select('*').eq('id', roomId).single()
    if (!room || room.game !== 'truco') throw new HttpError(404, 'Sala de truco não encontrada')
    const { data: players } = await db.from('room_players').select('user_id, seat').eq('room_id', roomId).order('seat')
    const me = players?.find((p) => p.user_id === user.id)
    if (!me) throw new HttpError(403, 'Você não está nesta sala')

    // ---------- iniciar partida ----------
    if (type === 'start') {
      if (room.host_id !== user.id) throw new HttpError(403, 'Apenas o anfitrião inicia a partida')
      if (room.status !== 'lobby') throw new HttpError(409, 'A partida já começou')
      if ((players?.length ?? 0) !== room.max_players) throw new HttpError(409, `Aguardando jogadores (${players?.length}/${room.max_players})`)
      const state = newGame(room.max_players as 2 | 4)
      state.version = 1
      const { data: game, error } = await db.from('truco_games').insert({ room_id: roomId, public_state: toPublic(state), version: 1 }).select('id').single()
      if (error) throw new HttpError(409, 'Partida já criada')
      await db.from('truco_private').insert({ game_id: game.id, state })
      await writeHands(db, game.id, state, players!)
      await db.from('rooms').update({ status: 'playing' }).eq('id', roomId)
      return json({ ok: true })
    }

    // ---------- carregar jogo ----------
    const { data: game } = await db.from('truco_games').select('id, version').eq('room_id', roomId).single()
    if (!game) throw new HttpError(404, 'Partida não iniciada')
    const { data: priv } = await db.from('truco_private').select('state').eq('game_id', game.id).single()
    const prev = priv!.state as FullState
    let next: FullState

    if (type === 'next_hand') {
      if (prev.phase !== 'hand_over') throw new HttpError(409, 'A mão ainda não terminou')
      if (prev.nextAt && Date.now() < prev.nextAt) throw new HttpError(425, 'Aguarde a próxima distribuição')
      next = dealHand(prev)
    } else {
      const a = { type, seat: me.seat, index: body.index, play: body.play } as Action
      next = applyAction(prev, a)
    }
    next.version = prev.version + 1

    // concorrência otimista: só grava se ninguém agiu antes
    const { data: upd } = await db.from('truco_games')
      .update({ public_state: toPublic(next), version: next.version, updated_at: new Date().toISOString() })
      .eq('id', game.id).eq('version', game.version).select('id')
    if (!upd?.length) throw new HttpError(409, 'O jogo mudou, tente novamente')
    await db.from('truco_private').update({ state: next }).eq('game_id', game.id)
    await writeHands(db, game.id, next, players!)

    if (next.phase === 'finished' && prev.phase !== 'finished') {
      await db.from('rooms').update({ status: 'finished' }).eq('id', roomId)
      for (const p of players!) {
        const won = teamOf(p.seat) === next.winner
        const { data: prof } = await db.from('profiles').select('truco_wins, truco_losses').eq('id', p.user_id).single()
        if (prof) await db.from('profiles').update(won ? { truco_wins: prof.truco_wins + 1 } : { truco_losses: prof.truco_losses + 1 }).eq('id', p.user_id)
      }
    }
    return json({ ok: true })
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message }, e.status)
    if (e instanceof RuleError) return json({ error: e.message }, 422)
    console.error(e)
    return json({ error: 'Erro interno' }, 500)
  }
})

/** Grava a mão de cada assento (em mão de ferro as cartas são às cegas: nada é revelado nem ao dono). */
async function writeHands(db: ReturnType<typeof admin>, gameId: string, s: FullState, players: { user_id: string; seat: number }[]) {
  const rows = players.map((p) => ({ game_id: gameId, seat: p.seat, user_id: p.user_id, cards: s.iron ? [] : s.hands[p.seat] ?? [] }))
  await db.from('truco_hands').upsert(rows, { onConflict: 'game_id,seat' })
}
