// Simulador de partidas do "100 Pra Cada": lógica minuto a minuto, determinística por seed.
// Considera overall, atributos, formação, entrosamento, estratégia, posição natural e fator aleatório.

export type Role = 'GOL' | 'ZAG' | 'LAT' | 'VOL' | 'MEI' | 'PON' | 'ATA'
export type Strategy = 'equilibrada' | 'ofensiva' | 'defensiva' | 'contra-ataque' | 'posse'

export interface Player {
  id: string; name: string; nationality: string; age: number; position: Role; overall: number
  pace: number; shooting: number; passing: number; dribbling: number; defending: number; physical: number
}

/** Formações: linhas do fundo para o ataque (o goleiro é sempre o primeiro slot). */
export const FORMATIONS: Record<string, Role[][]> = {
  '4-3-3': [['GOL'], ['LAT', 'ZAG', 'ZAG', 'LAT'], ['VOL', 'MEI', 'MEI'], ['PON', 'ATA', 'PON']],
  '4-4-2': [['GOL'], ['LAT', 'ZAG', 'ZAG', 'LAT'], ['MEI', 'VOL', 'VOL', 'MEI'], ['ATA', 'ATA']],
  '4-2-3-1': [['GOL'], ['LAT', 'ZAG', 'ZAG', 'LAT'], ['VOL', 'VOL'], ['PON', 'MEI', 'PON'], ['ATA']],
  '3-5-2': [['GOL'], ['ZAG', 'ZAG', 'ZAG'], ['LAT', 'VOL', 'MEI', 'MEI', 'LAT'], ['ATA', 'ATA']],
  '3-4-3': [['GOL'], ['ZAG', 'ZAG', 'ZAG'], ['LAT', 'VOL', 'MEI', 'LAT'], ['PON', 'ATA', 'PON']],
  '5-3-2': [['GOL'], ['LAT', 'ZAG', 'ZAG', 'ZAG', 'LAT'], ['VOL', 'MEI', 'MEI'], ['ATA', 'ATA']],
}
export const slotRoles = (f: string): Role[] => (FORMATIONS[f] ?? FORMATIONS['4-3-3']).flat()

export interface TeamInput {
  userId: string; name: string; formation: string; strategy: Strategy
  starters: Player[]          // na ordem dos slots da formação
  bench: Player[]
  captainId?: string | null; fkId?: string | null; pkId?: string | null
}

export interface PStat { goals: number; assists: number; shots: number; yellow: number; red: number; fouls: number; saves: number; rating: number; minutes: number }
export interface MatchEvent { m: number; type: string; team: 0 | 1 | null; player?: string; assist?: string; text: string; score: [number, number] }
export interface MatchResult {
  score: [number, number]; events: MatchEvent[]
  stats: { possession: [number, number]; shots: [number, number]; onTarget: [number, number]; fouls: [number, number]; yellow: [number, number]; red: [number, number]; corners: [number, number] }
  players: Record<string, PStat & { name: string; team: 0 | 1 }>
  penalties: [number, number] | null; winner: 0 | 1 | null; ratings: [number, number]
}

// ---------- RNG determinístico ----------
export function mulberry32(a: number) {
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
}
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))
const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0)

// ---------- Força do time ----------
const COMPAT: Record<Role, Partial<Record<Role, number>>> = {
  GOL: {}, ZAG: { LAT: 0.9, VOL: 0.88 }, LAT: { ZAG: 0.9, PON: 0.88, VOL: 0.85 }, VOL: { ZAG: 0.9, MEI: 0.93, LAT: 0.85 },
  MEI: { VOL: 0.93, PON: 0.92, ATA: 0.9 }, PON: { ATA: 0.93, MEI: 0.92, LAT: 0.88 }, ATA: { PON: 0.93, MEI: 0.9 },
}
/** Multiplicador de adequação de um jogador a um slot. */
export function fit(p: Player, slot: Role): number {
  if (p.position === slot) return 1
  if (p.position === 'GOL' || slot === 'GOL') return 0.35
  return COMPAT[p.position][slot] ?? 0.72
}

export interface OnField { p: Player; slot: Role; eff: number; out: boolean; yellow: number }

export function chemistry(team: TeamInput): number {
  let links = 0
  const s = team.starters
  for (let i = 0; i < s.length; i++) for (let j = i + 1; j < s.length; j++) if (s[i].nationality === s[j].nationality) links++
  const cap = team.starters.find((p) => p.id === team.captainId)
  return clamp(0.96 + Math.min(0.07, links * 0.004) + (cap ? (cap.overall - 70) / 1500 : 0), 0.94, 1.05)
}

export function lines(field: OnField[]) {
  const live = field.filter((f) => !f.out)
  const grp = (roles: Role[], fn: (f: OnField) => number) => avg(live.filter((f) => roles.includes(f.slot)).map(fn))
  const gk = live.find((f) => f.slot === 'GOL')
  const missing = 11 - live.length
  const pen = 1 - missing * 0.045
  return {
    gk: gk ? gk.eff * 0.7 + gk.p.defending * 0.3 : 30,
    def: grp(['ZAG', 'LAT', 'VOL'], (f) => (f.eff * 0.5 + f.p.defending * 0.35 + f.p.physical * 0.15)) * pen,
    mid: grp(['VOL', 'MEI', 'LAT', 'PON'], (f) => (f.eff * 0.5 + f.p.passing * 0.3 + f.p.dribbling * 0.2)) * pen,
    att: grp(['ATA', 'PON', 'MEI'], (f) => (f.eff * 0.45 + f.p.shooting * 0.25 + f.p.dribbling * 0.15 + f.p.pace * 0.15)) * pen,
  }
}

const STRAT: Record<Strategy, { att: number; def: number; mid: number; tempo: number; foul: number }> = {
  equilibrada: { att: 1, def: 1, mid: 1, tempo: 1, foul: 1 },
  ofensiva: { att: 1.06, def: 0.94, mid: 1, tempo: 1.12, foul: 1 },
  defensiva: { att: 0.93, def: 1.08, mid: 1, tempo: 0.9, foul: 1.15 },
  'contra-ataque': { att: 1.03, def: 1.02, mid: 0.95, tempo: 1, foul: 1.05 },
  posse: { att: 0.98, def: 0.99, mid: 1.07, tempo: 0.95, foul: 0.9 },
}
// Estilo da formação (pequenos bônus por onde há mais gente)
function formationBias(f: string) {
  const lns = FORMATIONS[f] ?? FORMATIONS['4-3-3']
  const d = lns[1].length, a = lns[lns.length - 1].length + (lns.length > 4 ? 1 : 0)
  return { def: 1 + (d - 4) * 0.012, att: 1 + (a - 2.5) * 0.01 }
}

// ---------- Simulação ----------
const pick = <T,>(rnd: () => number, xs: T[]) => xs[Math.floor(rnd() * xs.length)]
function weighted<T>(rnd: () => number, xs: T[], w: (x: T) => number): T {
  const ws = xs.map(w); const tot = ws.reduce((a, b) => a + b, 0); let r = rnd() * tot
  for (let i = 0; i < xs.length; i++) { r -= ws[i]; if (r <= 0) return xs[i] }
  return xs[xs.length - 1]
}
const SIDES = ['pela direita', 'pela esquerda', 'pelo meio', 'em velocidade', 'num contra-ataque rápido']

export function simulateMatch(home: TeamInput, away: TeamInput, seed: number, opts: { knockout?: boolean } = {}): MatchResult {
  const rnd = mulberry32(seed)
  const teams = [home, away] as const
  const chem = [chemistry(home), chemistry(away)]
  const field: OnField[][] = teams.map((t, i) => t.starters.map((p, k) => ({ p, slot: slotRoles(t.formation)[k], eff: p.overall * fit(p, slotRoles(t.formation)[k]) * chem[i], out: false, yellow: 0 })))
  const bench: Player[][] = teams.map((t) => t.bench.slice())
  const stats: Record<string, PStat & { name: string; team: 0 | 1 }> = {}
  const touch = (p: Player, team: 0 | 1) => (stats[p.id] ??= { name: p.name, team, goals: 0, assists: 0, shots: 0, yellow: 0, red: 0, fouls: 0, saves: 0, rating: 6, minutes: 0 })
  field.forEach((fs, i) => fs.forEach((f) => touch(f.p, i as 0 | 1)))
  const score: [number, number] = [0, 0]
  const tot = { poss: [0, 0], shots: [0, 0], on: [0, 0], fouls: [0, 0], y: [0, 0], r: [0, 0], c: [0, 0] }
  const events: MatchEvent[] = []
  const ev = (m: number, type: string, team: 0 | 1 | null, text: string, player?: Player, assist?: Player) =>
    events.push({ m, type, team, text, player: player?.id, assist: assist?.id, score: [score[0], score[1]] })
  const hs = [formationBias(home.formation), formationBias(away.formation)]
  const st = [STRAT[home.strategy] ?? STRAT.equilibrada, STRAT[away.strategy] ?? STRAT.equilibrada]
  const subsDone = [0, 0]

  ev(0, 'kickoff', null, `Bola rolando! ${home.name} x ${away.name}. Formações: ${home.formation} contra ${away.formation}.`)

  function goal(m: number, t: 0 | 1, scorer: Player, assister: Player | null, how: string) {
    score[t]++; touch(scorer, t).goals++; stats[scorer.id].rating += 1.2
    if (assister) { touch(assister, t).assists++; stats[assister.id].rating += 0.7 }
    ev(m, 'goal', t, `${how} GOOOOOL! ${scorer.name} (${teams[t].name})!${assister ? ` Assistência de ${assister.name}.` : ''}`, scorer, assister ?? undefined)
  }

  function shotOutcome(m: number, t: 0 | 1, shooter: Player, assister: Player | null, how: string, boost = 0): void {
    const o = (1 - t) as 0 | 1
    tot.shots[t]++; touch(shooter, t).shots++
    const gkF = field[o].find((f) => f.slot === 'GOL' && !f.out)
    const gkR = lines(field[o]).gk
    const sR = shooter.overall * 0.55 + shooter.shooting * 0.45
    if (rnd() > clamp(0.38 + shooter.shooting / 230 + boost, 0.3, 0.85)) {
      ev(m, 'miss', t, `${how} ${shooter.name} chuta e a bola passa perto da trave!`, shooter); return
    }
    tot.on[t]++
    const pGoal = clamp(0.3 + (sR - gkR) / 160 + boost, 0.1, 0.72)
    if (rnd() < pGoal) goal(m, t, shooter, assister, how)
    else {
      if (gkF) { touch(gkF.p, o).saves++; stats[gkF.p.id].rating += 0.3 }
      ev(m, 'save', t, `${how} ${shooter.name} finaliza e ${gkF?.p.name ?? 'o goleiro'} faz grande defesa!`, shooter)
      if (rnd() < 0.35) tot.c[t]++
    }
  }

  function minute(m: number) {
    const L = [lines(field[0]), lines(field[1])]
    const mid = [L[0].mid * st[0].mid, L[1].mid * st[1].mid]
    const pHome = clamp(Math.pow(mid[0], 3) / (Math.pow(mid[0], 3) + Math.pow(mid[1], 3)) + (rnd() - 0.5) * 0.06, 0.2, 0.8)
    const t: 0 | 1 = rnd() < pHome ? 0 : 1; const o = (1 - t) as 0 | 1
    tot.poss[t]++
    // faltas e cartões
    if (rnd() < 0.11 * st[o].foul) {
      const fouler = weighted(rnd, field[o].filter((f) => !f.out), (f) => (f.slot === 'ZAG' || f.slot === 'VOL' ? 2 : 1) * (100 - f.p.defending / 2) / 50)
      tot.fouls[o]++; touch(fouler.p, o).fouls++
      const r = rnd()
      if (r < 0.27) {
        fouler.yellow++; touch(fouler.p, o).yellow++; tot.y[o]++; stats[fouler.p.id].rating -= 0.3
        if (fouler.yellow >= 2) { fouler.out = true; touch(fouler.p, o).red++; tot.r[o]++; ev(m, 'red', o, `Segundo amarelo! ${fouler.p.name} (${teams[o].name}) é expulso!`, fouler.p) }
        else ev(m, 'yellow', o, `Cartão amarelo para ${fouler.p.name} (${teams[o].name}).`, fouler.p)
      } else if (r < 0.285) {
        fouler.out = true; touch(fouler.p, o).red++; tot.r[o]++; stats[fouler.p.id].rating -= 1.5
        ev(m, 'red', o, `Entrada violenta! Cartão vermelho direto para ${fouler.p.name} (${teams[o].name})!`, fouler.p)
      }
      // pênalti
      if (rnd() < 0.09) {
        const live = field[t].filter((f) => !f.out)
        const taker = live.find((f) => f.p.id === teams[t].pkId)?.p ?? weighted(rnd, live, (f) => f.p.shooting ** 2).p
        ev(m, 'penalty', t, `PÊNALTI para o ${teams[t].name}! ${taker.name} vai para a cobrança.`, taker)
        shotOutcome(m, t, taker, null, 'Na cobrança,', 0.28)
        return
      }
      // falta perigosa
      if (rnd() < 0.12) {
        const live = field[t].filter((f) => !f.out)
        const taker = live.find((f) => f.p.id === teams[t].fkId)?.p ?? weighted(rnd, live, (f) => f.p.shooting * f.p.passing).p
        ev(m, 'freekick', t, `Falta perigosa para o ${teams[t].name}. ${taker.name} bate...`, taker)
        shotOutcome(m, t, taker, null, 'Na bola parada,', -0.12)
      }
      return
    }
    // ataque
    const tempo = (st[t].tempo + st[o].tempo) / 2
    if (rnd() > 0.27 * tempo) return
    const att = L[t].att * st[t].att * hs[t].att, def = L[o].def * st[o].def * hs[o].def
    const quality = 1 / (1 + Math.exp(-(att - def) / 9))
    if (rnd() > 0.28 + quality * 0.5) { // desarme / jogada perdida
      if (rnd() < 0.2) { const d = weighted(rnd, field[o].filter((f) => !f.out && f.slot !== 'GOL'), (f) => f.p.defending); stats[d.p.id].rating += 0.1; ev(m, 'tackle', o, `${d.p.name} (${teams[o].name}) corta a jogada com um belo desarme.`, d.p) }
      return
    }
    const live = field[t].filter((f) => !f.out)
    const shooter = weighted(rnd, live.filter((f) => f.slot !== 'GOL'), (f) => ({ ATA: 6, PON: 3.2, MEI: 2, VOL: 0.6, LAT: 0.5, ZAG: 0.35, GOL: 0 }[f.slot]) * (f.p.shooting / 60) ** 2 * (f.eff / 70) ** 2).p
    const maybeAssist = weighted(rnd, live.filter((f) => f.p.id !== shooter.id && f.slot !== 'GOL'), (f) => (f.p.passing / 60) ** 2 * ({ MEI: 3, PON: 3, LAT: 1.6, VOL: 1.3, ATA: 1.5, ZAG: 0.4, GOL: 0 }[f.slot])).p
    const side = pick(rnd, SIDES)
    const assist = rnd() < 0.68 ? maybeAssist : null
    const how = assist
      ? `Jogada ${side}! ${assist.name} acha ${shooter.name}, que ${shooter.dribbling > 74 ? 'dribla o marcador e ' : ''}finaliza!`
      : `${shooter.name} arranca ${side}, ${shooter.dribbling > 74 ? 'dribla o marcador e ' : ''}finaliza!`
    shotOutcome(m, t, shooter, assist, how)
  }

  function trySub(m: number) {
    for (const t of [0, 1] as const) {
      if (subsDone[t] >= 3 || !bench[t].length || rnd() > 0.5) continue
      const cand = field[t].filter((f) => !f.out && f.slot !== 'GOL').sort((a, b) => (a.p.physical + a.eff / 2 + rnd() * 20) - (b.p.physical + b.eff / 2 + rnd() * 20))[0]
      if (!cand) continue
      const inn = bench[t].map((b, i) => ({ b, i, s: b.overall * fit(b, cand.slot) })).sort((a, b) => b.s - a.s)[0]
      bench[t].splice(inn.i, 1)
      ev(m, 'sub', t, `Substituição no ${teams[t].name}: sai ${cand.p.name}, entra ${inn.b.name}.`, inn.b)
      touch(inn.b, t)
      cand.p = inn.b; cand.eff = inn.b.overall * fit(inn.b, cand.slot) * chem[t]; cand.yellow = 0
      subsDone[t]++
    }
  }

  for (let m = 1; m <= 90; m++) {
    minute(m)
    if ([58, 66, 74, 82].includes(m)) trySub(m)
    if (m === 45) ev(45, 'half', null, `Fim do primeiro tempo: ${home.name} ${score[0]} x ${score[1]} ${away.name}.`)
  }
  ev(90, 'full', null, `Fim de jogo! ${home.name} ${score[0]} x ${score[1]} ${away.name}.`)

  let penalties: [number, number] | null = null
  let winner: 0 | 1 | null = score[0] > score[1] ? 0 : score[1] > score[0] ? 1 : null
  if (winner === null && opts.knockout) {
    const pk: [number, number] = [0, 0]
    const rate = (t: 0 | 1) => clamp(0.68 + avg(field[t].filter((f) => !f.out).map((f) => f.p.shooting)) / 600 - lines(field[1 - t]).gk / 900, 0.6, 0.85)
    for (let r = 0; r < 5 || pk[0] === pk[1]; r++) { for (const t of [0, 1] as const) if (rnd() < rate(t)) pk[t]++; if (r > 25) break }
    if (pk[0] === pk[1]) pk[rnd() < 0.5 ? 0 : 1]++
    penalties = pk; winner = pk[0] > pk[1] ? 0 : 1
    ev(90, 'penalties', winner, `Decisão por pênaltis: ${home.name} ${pk[0]} x ${pk[1]} ${away.name}.`)
  }

  // notas individuais
  const ratings: [number, number] = [0, 0]
  for (const [id, s] of Object.entries(stats)) {
    const t = s.team; const lost = score[t] < score[1 - t]
    s.rating = clamp(s.rating + (score[t] > score[1 - t] ? 0.4 : lost ? -0.3 : 0) + (rnd() - 0.5) * 0.5, 3, 10)
    s.rating = Math.round(s.rating * 10) / 10; s.minutes = 90
    void id
  }
  for (const t of [0, 1] as const) ratings[t] = Math.round(avg(Object.values(stats).filter((s) => s.team === t).map((s) => s.rating)) * 10) / 10
  const totalPoss = tot.poss[0] + tot.poss[1] || 1
  return {
    score, events, players: stats, penalties, winner, ratings,
    stats: { possession: [Math.round((tot.poss[0] / totalPoss) * 100), 100 - Math.round((tot.poss[0] / totalPoss) * 100)], shots: tot.shots as [number, number], onTarget: tot.on as [number, number], fouls: tot.fouls as [number, number], yellow: tot.y as [number, number], red: tot.r as [number, number], corners: tot.c as [number, number] },
  }
}

/** Overall geral do time (média dos titulares ajustada por posição e entrosamento). */
export function teamOverall(team: Pick<TeamInput, 'formation' | 'starters' | 'captainId'>): number {
  const roles = slotRoles(team.formation)
  const c = chemistry(team as TeamInput)
  return Math.round(avg(team.starters.map((p, i) => p.overall * fit(p, roles[i]))) * c)
}
