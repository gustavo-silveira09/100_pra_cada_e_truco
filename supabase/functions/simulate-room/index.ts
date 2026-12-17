// Gera o campeonato da sala (pontos corridos ou mata-mata) e simula TODAS as partidas no servidor.
// O resultado é gravado em `matches`; os clientes apenas reproduzem os eventos, sincronizados por `starts_at`.
import { admin, cors, HttpError, json, requireUser } from '../_shared/http.ts'
import { simulateMatch, slotRoles, teamOverall, fit, type Player, type TeamInput, type Strategy } from '../_shared/sim.ts'

const MATCH_SECONDS = 110      // duração da reprodução (90 min a ~1.2 s/min) — igual ao usado nas views `standings`/`top_scorers`
const GAP_SECONDS = 15         // intervalo entre rodadas
const LEAD_SECONDS = 8

/** Escalação automática para quem não confirmou: melhor jogador disponível por posição. */
function autoLineup(formation: string, squad: Player[]) {
  const roles = slotRoles(formation)
  const used = new Set<string>(); const slots: (Player | null)[] = new Array(11).fill(null)
  const order = roles.map((r, i) => ({ r, i })).sort((a, b) => (a.r === 'GOL' ? -1 : b.r === 'GOL' ? 1 : 0))
  for (const { r, i } of order) {
    const best = squad.filter((p) => !used.has(p.id)).sort((a, b) => b.overall * fit(b, r) - a.overall * fit(a, r))[0]
    if (best) { slots[i] = best; used.add(best.id) }
  }
  const bench = squad.filter((p) => !used.has(p.id)).sort((a, b) => b.overall - a.overall).slice(0, 7)
  return { slots, bench }
}

const nextPow2 = (n: number) => { let p = 1; while (p < n) p *= 2; return p }
const stageName = (teams: number) => (teams === 2 ? 'final' : teams === 4 ? 'semi' : teams === 8 ? 'quartas' : 'oitavas')

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  try {
    const db = admin()
    const user = await requireUser(req, db)
    const { roomId, mode: modeIn } = await req.json()
    const { data: room } = await db.from('rooms').select('*').eq('id', roomId).single()
    if (!room || room.game !== 'cem_pra_cada') throw new HttpError(404, 'Sala não encontrada')
    if (room.host_id !== user.id) throw new HttpError(403, 'Apenas o anfitrião pode iniciar as partidas')
    if (room.status !== 'lineup') throw new HttpError(409, 'A fase de escalação não está aberta')
    const mode: 'league' | 'knockout' = (modeIn ?? room.settings?.mode) === 'knockout' ? 'knockout' : 'league'

    const [{ data: members }, { data: lineups }, { data: squadRows }, { data: profs }] = await Promise.all([
      db.from('room_players').select('user_id').eq('room_id', roomId),
      db.from('lineups').select('*').eq('room_id', roomId),
      db.from('squad').select('user_id, players(*)').eq('room_id', roomId),
      db.from('profiles').select('id, username').in('id', (await db.from('room_players').select('user_id').eq('room_id', roomId)).data!.map((m) => m.user_id)),
    ])
    const names = new Map(profs!.map((p) => [p.id, p.username]))
    const squads = new Map<string, Player[]>()
    for (const r of squadRows ?? []) {
      const p = r.players as unknown as Player
      if (!squads.has(r.user_id)) squads.set(r.user_id, [])
      squads.get(r.user_id)!.push(p)
    }

    // ---- monta TeamInput de cada participante ----
    const teams = new Map<string, TeamInput>()
    for (const m of members!) {
      const squad = squads.get(m.user_id) ?? []
      if (squad.length < 11) throw new HttpError(409, `${names.get(m.user_id)} tem menos de 11 jogadores no elenco`)
      const byId = new Map(squad.map((p) => [p.id, p]))
      const lu = lineups?.find((l) => l.user_id === m.user_id)
      const formation = lu?.formation ?? '4-3-3'
      let starters: Player[]; let bench: Player[]
      const chosen = (lu?.slots as (string | null)[] | undefined)?.map((id) => (id ? byId.get(id) ?? null : null)) ?? []
      if (lu?.ready && chosen.length === 11 && chosen.every(Boolean)) {
        starters = chosen as Player[]; bench = ((lu.bench as string[]) ?? []).map((id) => byId.get(id)).filter(Boolean) as Player[]
      } else {
        const a = autoLineup(formation, squad); starters = a.slots as Player[]; bench = a.bench
      }
      teams.set(m.user_id, { userId: m.user_id, name: names.get(m.user_id) ?? 'Time', formation, strategy: (lu?.strategy ?? 'equilibrada') as Strategy, starters, bench, captainId: lu?.captain, fkId: lu?.fk_taker, pkId: lu?.pk_taker })
    }
    const ids = [...teams.keys()]

    // ---- calendário ----
    type Fixture = { home: string; away: string; round: number; stage: string }
    const rows: Record<string, unknown>[] = []
    const base = Date.now() + LEAD_SECONDS * 1000
    const startOf = (round: number) => new Date(base + (round - 1) * (MATCH_SECONDS + GAP_SECONDS) * 1000).toISOString()
    const results = new Map<string, { gf: number; ga: number; pts: number; w: number; d: number; l: number }>(ids.map((i) => [i, { gf: 0, ga: 0, pts: 0, w: 0, d: 0, l: 0 }]))
    const play = (f: Fixture, knockout: boolean) => {
      const seed = Math.floor(Math.random() * 2 ** 31)
      const r = simulateMatch(teams.get(f.home)!, teams.get(f.away)!, seed, { knockout })
      const winner = r.winner === 0 ? f.home : r.winner === 1 ? f.away : null
      rows.push({
        room_id: roomId, stage: f.stage, round: f.round, home: f.home, away: f.away, score_home: r.score[0], score_away: r.score[1],
        penalties: r.penalties, winner, events: r.events, stats: { ...r.stats, ratings: r.ratings }, players: r.players, seed, starts_at: startOf(f.round),
      })
      const h = results.get(f.home)!, a = results.get(f.away)!
      h.gf += r.score[0]; h.ga += r.score[1]; a.gf += r.score[1]; a.ga += r.score[0]
      if (r.score[0] > r.score[1]) { h.w++; a.l++; h.pts += 3 } else if (r.score[0] < r.score[1]) { a.w++; h.l++; a.pts += 3 } else { h.d++; a.d++; h.pts++; a.pts++ }
      return winner
    }

    let champion: string
    if (mode === 'league') {
      // método do círculo: todos contra todos, 1 turno
      const list: (string | null)[] = [...ids]; if (list.length % 2) list.push(null)
      const n = list.length
      for (let round = 1; round < n; round++) {
        for (let i = 0; i < n / 2; i++) {
          const a = list[i], b = list[n - 1 - i]
          if (a && b) play({ home: round % 2 ? a : b, away: round % 2 ? b : a, round, stage: 'liga' }, false)
        }
        list.splice(1, 0, list.pop()!)
      }
      champion = [...results.entries()].sort((x, y) => y[1].pts - x[1].pts || (y[1].gf - y[1].ga) - (x[1].gf - x[1].ga) || y[1].gf - x[1].gf)[0][0]
    } else {
      const seeds = [...ids].sort((a, b) => teamOverall(teams.get(b)!) - teamOverall(teams.get(a)!))
      let alive = seeds; let round = 1
      const size = nextPow2(alive.length); const byes = size - alive.length
      while (alive.length > 1) {
        const bye = round === 1 ? alive.slice(0, byes) : []
        const field = round === 1 ? alive.slice(byes) : alive
        const winners: string[] = []
        for (let i = 0; i < field.length / 2; i++) {
          const w = play({ home: field[i], away: field[field.length - 1 - i], round, stage: stageName(round === 1 ? size : alive.length) }, true)
          winners.push(w!)
        }
        alive = [...bye, ...winners].sort((a, b) => seeds.indexOf(a) - seeds.indexOf(b)); round++
      }
      champion = alive[0]
    }

    const { error } = await db.from('matches').insert(rows)
    if (error) throw new HttpError(500, 'Falha ao salvar partidas: ' + error.message)
    await db.from('rooms').update({ status: 'matches' }).eq('id', roomId)

    // ---- estatísticas dos perfis (somente servidor) ----
    for (const [uid, r] of results) {
      const { data: p } = await db.from('profiles').select('wins, draws, losses, goals_for, goals_against, titles').eq('id', uid).single()
      if (!p) continue
      await db.from('profiles').update({
        wins: p.wins + r.w, draws: p.draws + r.d, losses: p.losses + r.l, goals_for: p.goals_for + r.gf, goals_against: p.goals_against + r.ga,
        titles: p.titles + (uid === champion ? 1 : 0),
      }).eq('id', uid)
    }
    return json({ ok: true, matches: rows.length, champion, mode })
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message }, e.status)
    console.error(e)
    return json({ error: 'Erro interno' }, 500)
  }
})
