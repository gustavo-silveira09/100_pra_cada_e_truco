// Motor puro do Truco Paulista (sem dependências). Usado pela Edge Function `truco-action`.
// 40 cartas (sem 8, 9, 10), vira define a manilha, 2 ou 4 jogadores, jogo até 12 pontos.

export type Suit = 'D' | 'S' | 'H' | 'C' // ouros, espadas, copas, paus
export interface Card { r: string; s: Suit }
export type Team = 0 | 1
export type TrickResult = Team | 'T'

export const RANKS = ['4', '5', '6', '7', 'Q', 'J', 'K', 'A', '2', '3'] // fraca -> forte
export const SUITS: Suit[] = ['D', 'S', 'H', 'C'] // força da manilha: ouros < espadas < copas < paus (zap)
export const BET_LEVELS = [1, 3, 6, 9, 12]
export const BET_NAMES: Record<number, string> = { 3: 'TRUCO', 6: 'SEIS', 9: 'NOVE', 12: 'DOZE' }

export type Phase = 'playing' | 'betting' | 'eleven' | 'hand_over' | 'finished'

export interface TableCard { seat: number; card: Card }

export interface PublicState {
  n: 2 | 4
  scores: [number, number]
  dealer: number
  vira: Card | null
  manilha: string
  turn: number
  table: TableCard[]            // cartas da vaza atual
  tricks: TrickResult[]         // resultado das vazas já jogadas
  pastTricks: TableCard[][]     // cartas das vazas anteriores (para exibição)
  handValue: number
  pending: { by: number; to: number } | null // pedido de aumento aguardando resposta
  lastRaiser: Team | null
  phase: Phase
  iron: boolean                 // mão de ferro (11x11): cartas às cegas, sem truco
  elevenTeam: Team | null       // time com 11 que decide jogar ou correr
  handsCount: number[]          // nº de cartas restantes por assento
  winner: Team | null
  handWinner: Team | 'T' | null
  nextAt: number | null         // epoch ms: quando a próxima mão pode ser distribuída
  log: string[]
  version: number
}

export interface FullState extends PublicState { hands: Card[][] }

export type Action =
  | { type: 'play'; seat: number; index: number }
  | { type: 'truco'; seat: number }     // pedir truco/aumentar (também contra-aumento)
  | { type: 'accept'; seat: number }
  | { type: 'refuse'; seat: number }
  | { type: 'eleven'; seat: number; play: boolean }

export const teamOf = (seat: number): Team => (seat % 2) as Team
const nextSeat = (n: number, seat: number) => (seat + 1) % n

export function rankIdx(c: Card) { return RANKS.indexOf(c.r) }
export function manilhaFor(vira: Card): string { return RANKS[(rankIdx(vira) + 1) % RANKS.length] }
export function cardName(c: Card) {
  const s = { D: '♦', S: '♠', H: '♥', C: '♣' }[c.s]
  return `${c.r}${s}`
}

/** Força absoluta de uma carta dada a manilha. Maior vence. */
export function strength(c: Card, manilha: string): number {
  if (c.r === manilha) return 100 + SUITS.indexOf(c.s)
  return rankIdx(c)
}

export function makeDeck(): Card[] {
  const d: Card[] = []
  for (const r of RANKS) for (const s of SUITS) d.push({ r, s })
  return d
}

export function shuffle<T>(arr: T[], rnd: () => number = Math.random): T[] {
  const a = arr.slice()
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

/** Decide o resultado da mão a partir das vazas. null = ainda indefinido. */
export function resolveHand(tricks: TrickResult[]): Team | 'T' | null {
  const [a, b, c] = tricks
  if (a === undefined || b === undefined) return null
  if (a !== 'T' && b === a) return a
  if (a !== 'T' && b === 'T') return a
  if (a === 'T' && b !== 'T') return b
  if (c === undefined) return null
  if (c !== 'T') return c
  if (a !== 'T') return a // 1x1 e terceira empatada: vale a primeira
  return 'T'
}

export function newGame(n: 2 | 4, rnd: () => number = Math.random): FullState {
  const s: FullState = {
    n, scores: [0, 0], dealer: n - 1, vira: null, manilha: '', turn: 0, table: [], tricks: [], pastTricks: [],
    handValue: 1, pending: null, lastRaiser: null, phase: 'playing', iron: false, elevenTeam: null,
    handsCount: new Array(n).fill(0), winner: null, handWinner: null, nextAt: null, log: [], version: 0, hands: [],
  }
  return dealHand(s, rnd)
}

/** Distribui uma nova mão. O dealer avança; começa quem está à esquerda do dealer. */
export function dealHand(prev: FullState, rnd: () => number = Math.random): FullState {
  const s: FullState = JSON.parse(JSON.stringify(prev))
  const deck = shuffle(makeDeck(), rnd)
  s.dealer = nextSeat(s.n, s.dealer)
  s.hands = Array.from({ length: s.n }, () => [])
  for (let i = 0; i < 3; i++) for (let p = 0; p < s.n; p++) s.hands[p].push(deck.pop()!)
  s.vira = deck.pop()!
  s.manilha = manilhaFor(s.vira)
  s.table = []; s.tricks = []; s.pastTricks = []
  s.handValue = 1; s.pending = null; s.lastRaiser = null
  s.handWinner = null; s.nextAt = null
  s.turn = nextSeat(s.n, s.dealer)
  s.handsCount = new Array(s.n).fill(3)
  s.iron = s.scores[0] === 11 && s.scores[1] === 11
  s.elevenTeam = null
  s.phase = 'playing'
  if (!s.iron && (s.scores[0] === 11 || s.scores[1] === 11)) {
    s.elevenTeam = s.scores[0] === 11 ? 0 : 1
    s.phase = 'eleven'
    s.handValue = 3
  }
  return s
}

export class RuleError extends Error {}
const fail = (m: string): never => { throw new RuleError(m) }

function award(s: FullState, team: Team, pts: number, why: string) {
  s.scores[team] = Math.min(12, s.scores[team] + pts)
  s.handWinner = team
  s.log.push(`${why} Time ${team + 1} marca ${pts}.`)
  s.pending = null
  s.table = []
  if (s.scores[team] >= 12) { s.phase = 'finished'; s.winner = team; s.log.push(`Time ${team + 1} venceu a partida!`) }
  else { s.phase = 'hand_over'; s.nextAt = Date.now() + 3500 }
}

function endTrick(s: FullState) {
  let best = -1, bestSeat = -1, tie = false
  for (const t of s.table) {
    const st = strength(t.card, s.manilha)
    if (st > best) { best = st; bestSeat = t.seat; tie = false }
    else if (st === best && teamOf(t.seat) !== teamOf(bestSeat)) tie = true
  }
  s.pastTricks.push(s.table)
  s.table = []
  if (tie) {
    s.tricks.push('T')
    s.log.push('Vaza empatada (embuchou).')
    // quem iniciou a vaza empatada joga de novo; em empate segue quem abriu
    s.turn = s.pastTricks[s.pastTricks.length - 1][0].seat
  } else {
    s.tricks.push(teamOf(bestSeat))
    s.log.push(`Time ${teamOf(bestSeat) + 1} leva a vaza.`)
    s.turn = bestSeat
  }
  const res = resolveHand(s.tricks)
  if (res === 'T') {
    s.handWinner = 'T'; s.log.push('Mão empatada, ninguém pontua.'); s.table = []; s.pending = null
    s.phase = 'hand_over'; s.nextAt = Date.now() + 3500
  } else if (res !== null) award(s, res, s.handValue, `Mão decidida.`)
}

/** Aplica uma ação com validação completa. Lança RuleError se inválida. */
export function applyAction(prev: FullState, a: Action): FullState {
  const s: FullState = JSON.parse(JSON.stringify(prev))
  if (s.phase === 'finished') fail('Partida encerrada.')
  if (a.seat < 0 || a.seat >= s.n) fail('Assento inválido.')
  const team = teamOf(a.seat)

  if (a.type === 'eleven') {
    if (s.phase !== 'eleven' || s.elevenTeam !== team) fail('Não há decisão de mão de onze para você.')
    if (a.play) { s.phase = 'playing'; s.log.push(`Time ${team + 1} joga a mão de onze (vale 3).`) }
    else { s.log.push(`Time ${team + 1} correu da mão de onze.`); award(s, (1 - team) as Team, 1, 'Mão de onze recusada.') }
    s.version++; return s
  }

  if (s.phase === 'betting') {
    const p = s.pending!
    if (a.type === 'accept' || a.type === 'refuse') {
      if (team === teamOf(p.by)) fail('Quem pediu aguarda a resposta.')
      if (a.type === 'accept') {
        s.handValue = p.to; s.lastRaiser = teamOf(p.by); s.pending = null; s.phase = 'playing'
        s.log.push(`Time ${team + 1} aceitou ${BET_NAMES[p.to]}. Mão vale ${p.to}.`)
      } else {
        const prevValue = BET_LEVELS[BET_LEVELS.indexOf(p.to) - 1]
        s.log.push(`Time ${team + 1} correu!`)
        award(s, teamOf(p.by), prevValue, 'Recusou o aumento.')
      }
      s.version++; return s
    }
    if (a.type === 'truco') { // contra-aumento
      if (team === teamOf(p.by)) fail('Você não pode aumentar o próprio pedido.')
      const next = BET_LEVELS[BET_LEVELS.indexOf(p.to) + 1]
      if (!next) fail('Valor máximo já pedido.')
      s.handValue = p.to; s.lastRaiser = teamOf(p.by)
      s.pending = { by: a.seat, to: next }
      s.log.push(`Time ${team + 1} pede ${BET_NAMES[next]}!`)
      s.version++; return s
    }
    return fail('Responda ao pedido de aumento primeiro.')
  }

  if (s.phase !== 'playing') fail('Ação indisponível agora.')
  if (a.seat !== s.turn) fail('Não é a sua vez.')

  if (a.type === 'truco') {
    if (s.iron) fail('Mão de ferro: não é permitido pedir truco.')
    if (s.elevenTeam !== null) fail('Mão de onze: não é permitido pedir truco.')
    if (s.lastRaiser === team) fail('Seu time foi o último a aumentar.')
    const next = BET_LEVELS[BET_LEVELS.indexOf(s.handValue) + 1]
    if (!next) fail('Valor máximo da mão.')
    s.pending = { by: a.seat, to: next }; s.phase = 'betting'
    s.log.push(`Assento ${a.seat + 1} pede ${BET_NAMES[next]}!`)
    s.version++; return s
  }

  if (a.type === 'play') {
    const hand = s.hands[a.seat]
    if (!hand[a.index]) fail('Carta inexistente.')
    const [card] = hand.splice(a.index, 1)
    s.handsCount[a.seat] = hand.length
    s.table.push({ seat: a.seat, card })
    if (s.table.length === s.n) endTrick(s)
    else s.turn = nextSeat(s.n, s.turn)
    s.version++; return s
  }
  return fail('Ação desconhecida.')
}

/** Remove informação privada (mãos) e, em mão de ferro, nada é revelado. */
export function toPublic(s: FullState): PublicState {
  const { hands: _h, ...pub } = s
  return { ...pub, log: s.log.slice(-30) }
}
