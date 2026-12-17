import { useEffect, useRef } from 'react'
import { callFn } from '../lib/supabase'
import type { Room, RoomPlayer } from '../lib/types'
import { BET_NAMES, BET_LEVELS, teamOf, type Card, type PublicState } from '../../supabase/functions/_shared/truco'
import { Avatar, useAction } from './Ui'

const SUIT: Record<string, string> = { D: '♦', S: '♠', H: '♥', C: '♣' }
const SUIT_NAME: Record<string, string> = { D: 'Ouros', S: 'Espadas', H: 'Copas', C: 'Paus' }

export function CardFace({ c, size = 'md', glow, onClick, disabled }: { c: Card; size?: 'sm' | 'md'; glow?: boolean; onClick?: () => void; disabled?: boolean }) {
  const red = c.s === 'D' || c.s === 'H'
  const dim = size === 'sm' ? 'h-20 w-14 text-lg' : 'h-28 w-20 text-2xl sm:h-32 sm:w-24'
  return (
    <button onClick={onClick} disabled={disabled || !onClick} title={`${c.r} de ${SUIT_NAME[c.s]}`}
      className={`relative ${dim} animate-pop rounded-xl border border-slate-300 bg-white font-bold shadow-xl transition ${red ? 'text-red-600' : 'text-slate-900'} ${onClick && !disabled ? 'cursor-pointer hover:-translate-y-3 hover:shadow-brand-500/40' : ''} ${glow ? 'ring-4 ring-amber-400' : ''} disabled:cursor-default`}>
      <span className="absolute left-1.5 top-1 leading-none">{c.r}<br />{SUIT[c.s]}</span>
      <span className="absolute inset-0 grid place-items-center text-4xl sm:text-5xl">{SUIT[c.s]}</span>
      <span className="absolute bottom-1 right-1.5 rotate-180 leading-none">{c.r}<br />{SUIT[c.s]}</span>
    </button>
  )
}
export const CardBack = ({ size = 'md', onClick }: { size?: 'sm' | 'md'; onClick?: () => void }) => (
  <button onClick={onClick} disabled={!onClick} className={`${size === 'sm' ? 'h-20 w-14' : 'h-28 w-20 sm:h-32 sm:w-24'} rounded-xl border-2 border-white/80 bg-[repeating-linear-gradient(45deg,#14532d,#14532d_6px,#166534_6px,#166534_12px)] shadow-lg ${onClick ? 'hover:-translate-y-3 transition' : ''}`} />
)

export function TrucoTable({ room, players, state, hand, userId, online }: { room: Room; players: RoomPlayer[]; state: PublicState; hand: Card[]; userId: string; online: Set<string> }) {
  const { run, busy } = useAction()
  const me = players.find((p) => p.user_id === userId)
  const mySeat = me?.seat ?? 0
  const myTeam = teamOf(mySeat)
  const s = state
  const send = (type: string, extra: Record<string, unknown> = {}) => run(() => callFn('truco-action', { roomId: room.id, type, ...extra }))
  const myTurn = s.phase === 'playing' && s.turn === mySeat
  const bySeat = (seat: number) => players.find((p) => p.seat === seat)
  // posição relativa à minha cadeira: 0 = eu (baixo), 1 = esquerda, 2 = topo, 3 = direita
  const rel = (seat: number) => (seat - mySeat + s.n) % s.n
  const pos = (seat: number) => (s.n === 2 ? (rel(seat) === 0 ? 'bottom' : 'top') : (['bottom', 'left', 'top', 'right'] as const)[rel(seat)])

  // próxima mão: qualquer cliente tenta após o intervalo (o servidor ignora duplicatas)
  const dealing = useRef(0)
  useEffect(() => {
    if (s.phase !== 'hand_over' || !s.nextAt || dealing.current === s.version) return
    dealing.current = s.version
    const wait = Math.max(0, s.nextAt - Date.now()) + 200 + Math.random() * 800
    const t = setTimeout(() => { callFn('truco-action', { roomId: room.id, type: 'next_hand' }).catch(() => {}) }, wait)
    return () => clearTimeout(t)
  }, [s.phase, s.version])

  const canTruco = myTurn && !s.iron && s.elevenTeam === null && s.lastRaiser !== myTeam && s.handValue < 12
  const nextLevel = BET_LEVELS[BET_LEVELS.indexOf(s.handValue) + 1]
  const pend = s.phase === 'betting' ? s.pending : null
  const mustAnswer = pend && teamOf(pend.by) !== myTeam
  const raiseTo = pend ? BET_LEVELS[BET_LEVELS.indexOf(pend.to) + 1] : undefined
  const myCount = s.handsCount[mySeat] ?? 0
  const label = (t: 0 | 1) => (s.n === 4 ? `Time ${t + 1} (${players.filter((p) => teamOf(p.seat) === t).map((p) => p.profiles?.username).join(' & ')})` : players.find((p) => teamOf(p.seat) === t)?.profiles?.username ?? `Time ${t + 1}`)

  const Seat = ({ seat }: { seat: number }) => {
    const p = bySeat(seat); const turn = s.turn === seat && s.phase === 'playing'
    return (
      <div className={`flex flex-col items-center gap-1 ${turn ? 'animate-glow rounded-2xl p-1' : ''}`}>
        <Avatar size={44} url={p?.profiles?.avatar_url} name={p?.profiles?.username ?? '?'} online={online.has(p?.user_id ?? '')} />
        <div className="text-xs font-bold">{p?.profiles?.username}{s.dealer === seat && <span className="ml-1 rounded bg-white/15 px-1 text-[9px]">D</span>}</div>
        {seat !== mySeat && <div className="flex -space-x-8">{Array.from({ length: s.handsCount[seat] ?? 0 }).map((_, i) => <CardBack key={i} size="sm" />)}</div>}
      </div>
    )
  }
  const played = (seat: number) => s.table.find((t) => t.seat === seat)?.card

  return (
    <div className="space-y-3">
      <div className="card grid grid-cols-2 items-center gap-3 sm:grid-cols-4">
        {([0, 1] as const).map((t) => <div key={t} className={`rounded-xl p-2 text-center ${t === myTeam ? 'bg-brand-500/15' : 'bg-pitch-700/50'}`}><div className="truncate text-xs text-slate-300">{label(t)}{t === myTeam ? ' (você)' : ''}</div><div className="font-display text-5xl font-extrabold">{s.scores[t]}</div></div>)}
        <div className="text-center"><div className="label">Vira</div>{s.vira && <div className="mt-1 flex justify-center"><CardFace c={s.vira} size="sm" /></div>}</div>
        <div className="text-center"><div className="label">Manilha</div><div className="font-display text-4xl font-extrabold text-amber-300">{s.manilha}</div><div className="text-xs text-slate-400">Mão vale <b className="text-white">{s.handValue}</b>{s.iron ? ' · FERRO' : s.elevenTeam !== null ? ' · ONZE' : ''}</div></div>
      </div>

      <div className="pitch relative grid min-h-[420px] grid-cols-3 grid-rows-3 place-items-center rounded-3xl border-4 border-amber-900/60 p-2 shadow-inner" style={{ background: 'radial-gradient(ellipse at center,#166534,#14532d 70%,#0b3a1f)' }}>
        {(s.n === 4 ? [0, 1, 2, 3] : [0, 1]).map((seat) => {
          const where = pos(seat); const cls = where === 'top' ? 'col-start-2 row-start-1' : where === 'bottom' ? 'col-start-2 row-start-3' : where === 'left' ? 'col-start-1 row-start-2' : 'col-start-3 row-start-2'
          return <div key={seat} className={cls}><Seat seat={seat} /></div>
        })}
        <div className="col-start-2 row-start-2 grid place-items-center">
          <div className="relative h-36 w-44 sm:h-40 sm:w-56">
            {s.table.map((t) => {
              const where = pos(t.seat)
              const p = { top: 'left-1/2 top-0 -translate-x-1/2', bottom: 'left-1/2 bottom-0 -translate-x-1/2', left: 'left-0 top-1/2 -translate-y-1/2', right: 'right-0 top-1/2 -translate-y-1/2' }[where]
              return <div key={t.seat} className={`absolute ${p}`}><CardFace c={t.card} size="sm" /></div>
            })}
            {s.table.length === 0 && s.phase === 'playing' && <div className="grid h-full place-items-center text-center text-sm text-white/60">{myTurn ? 'Sua vez de jogar' : `Vez de ${bySeat(s.turn)?.profiles?.username}`}</div>}
            {s.phase === 'hand_over' && <div className="grid h-full place-items-center text-center font-display text-2xl font-bold text-amber-300">{s.handWinner === 'T' ? 'Mão empatada' : s.handWinner !== null ? `Ponto do ${label(s.handWinner)}` : ''}</div>}
          </div>
        </div>
      </div>

      {/* indicadores das vazas */}
      <div className="flex items-center justify-center gap-2 text-xs text-slate-400">Vazas: {[0, 1, 2].map((i) => <span key={i} className={`grid h-6 w-6 place-items-center rounded-full font-bold ${s.tricks[i] === undefined ? 'bg-pitch-700' : s.tricks[i] === 'T' ? 'bg-slate-500 text-white' : s.tricks[i] === myTeam ? 'bg-brand-500 text-pitch-950' : 'bg-red-500 text-white'}`}>{s.tricks[i] === undefined ? '' : s.tricks[i] === 'T' ? '=' : s.tricks[i] === myTeam ? '✓' : '✗'}</span>)}</div>

      <div className="card space-y-3">
        {s.phase === 'finished' && <div className="animate-pop text-center font-display text-4xl font-extrabold text-amber-300">🏆 {s.winner === myTeam ? 'Vitória!' : 'Derrota'} — {label(s.winner!)}</div>}
        {pend && (
          <div className="animate-pop rounded-xl border border-amber-400/50 bg-amber-400/10 p-3 text-center">
            <div className="font-display text-3xl font-extrabold text-amber-300">{BET_NAMES[pend.to]}!</div>
            <div className="text-sm">{bySeat(pend.by)?.profiles?.username} pediu {BET_NAMES[pend.to]} (vale {pend.to}).</div>
            {mustAnswer ? (
              <div className="mt-2 flex flex-wrap justify-center gap-2">
                <button className="btn-primary" disabled={busy} onClick={() => send('accept')}>✔ Aceitar</button>
                {raiseTo && <button className="btn-ghost" disabled={busy} onClick={() => send('truco')}>⬆ {BET_NAMES[raiseTo]}!</button>}
                <button className="btn-danger" disabled={busy} onClick={() => send('refuse')}>✖ Correr</button>
              </div>
            ) : <div className="mt-1 text-xs text-slate-400">Aguardando resposta do adversário…</div>}
          </div>
        )}
        {s.phase === 'eleven' && (
          s.elevenTeam === myTeam ? (
            <div className="animate-pop rounded-xl border border-amber-400/50 bg-amber-400/10 p-3 text-center">
              <div className="font-display text-2xl font-extrabold text-amber-300">MÃO DE ONZE</div>
              <div className="text-sm">Veja suas cartas: jogar vale 3 pontos; correr dá 1 ponto ao adversário.</div>
              <div className="mt-2 flex justify-center gap-2"><button className="btn-primary" disabled={busy} onClick={() => send('eleven', { play: true })}>Jogar</button><button className="btn-danger" disabled={busy} onClick={() => send('eleven', { play: false })}>Correr</button></div>
            </div>
          ) : <div className="text-center text-sm text-amber-200">O adversário está decidindo a mão de onze…</div>
        )}
        {s.iron && s.phase === 'playing' && <div className="text-center text-sm text-amber-200">🔒 MÃO DE FERRO: cartas às cegas e sem truco.</div>}

        <div className="flex flex-wrap items-end justify-center gap-3">
          {hand.length > 0 ? hand.map((c, i) => <CardFace key={`${c.r}${c.s}`} c={c} onClick={myTurn ? () => send('play', { index: i }) : undefined} disabled={busy} />)
            : Array.from({ length: myCount }).map((_, i) => <CardBack key={i} onClick={myTurn ? () => send('play', { index: i }) : undefined} />)}
        </div>
        <div className="flex justify-center">
          {canTruco && nextLevel && <button className="btn-primary px-8 text-lg" disabled={busy} onClick={() => send('truco')}>🔥 {BET_NAMES[nextLevel]}!</button>}
          {s.phase === 'playing' && !myTurn && <span className="text-sm text-slate-400">Aguardando {bySeat(s.turn)?.profiles?.username}…</span>}
        </div>
        <div className="max-h-28 space-y-0.5 overflow-y-auto rounded-lg bg-pitch-950/50 p-2 text-xs text-slate-400">{[...s.log].reverse().slice(0, 8).map((l, i) => <div key={i}>{l}</div>)}</div>
      </div>
    </div>
  )
}
