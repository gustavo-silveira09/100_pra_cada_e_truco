import { useState } from 'react'
import { callFn, rpc } from '../lib/supabase'
import type { Room, RoomPlayer } from '../lib/types'
import { Avatar, useAction, useToast } from './Ui'

export function Lobby({ room, players, online, userId }: { room: Room; players: RoomPlayer[]; online: Set<string>; userId: string }) {
  const isHost = room.host_id === userId
  const { run, busy } = useAction()
  const toast = useToast()
  const [mode, setMode] = useState(room.settings.mode)
  const [timer, setTimer] = useState(room.settings.timer)
  const [inc, setInc] = useState(room.settings.increment)
  const truco = room.game === 'truco'
  const full = players.length === room.max_players
  const copy = async (t: string) => { await navigator.clipboard?.writeText(t).catch(() => {}); toast('Copiado!') }
  const link = `${location.origin}/entrar/${room.code}`
  const saveSettings = (patch: Record<string, unknown>) => run(() => rpc('set_room_settings', { p_room: room.id, p_settings: patch }))

  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <div className="card lg:col-span-2">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="label">Código de convite</div>
            <button onClick={() => copy(room.code)} className="font-display text-5xl font-extrabold tracking-[0.25em] text-brand-400">{room.code}</button>
          </div>
          <div className="flex gap-2"><button className="btn-ghost" onClick={() => copy(link)}>🔗 Copiar link</button></div>
        </div>
        <div className="label mb-2 mt-5">Participantes ({players.length}/{room.max_players})</div>
        <div className="grid gap-2 sm:grid-cols-2">
          {players.map((p) => (
            <div key={p.user_id} className="flex items-center gap-3 rounded-xl bg-pitch-700/60 p-2.5">
              <Avatar url={p.profiles?.avatar_url} name={p.profiles?.username ?? '?'} online={online.has(p.user_id)} />
              <div className="min-w-0 flex-1">
                <div className="truncate font-semibold">{p.profiles?.username} {p.user_id === room.host_id && <span title="Anfitrião">👑</span>}</div>
                <div className="text-xs text-slate-400">{truco ? `Assento ${p.seat + 1} · Time ${(p.seat % 2) + 1}` : `Saldo R$ ${p.balance} mi`}</div>
              </div>
              {isHost && p.user_id !== userId && <button className="text-xs text-red-400 hover:text-red-300" onClick={() => run(() => rpc('kick_player', { p_room: room.id, p_user: p.user_id }))}>Expulsar</button>}
            </div>
          ))}
          {Array.from({ length: room.max_players - players.length }).map((_, i) => (
            <div key={i} className="grid h-[58px] place-items-center rounded-xl border border-dashed border-white/10 text-sm text-slate-500">Aguardando jogador…</div>
          ))}
        </div>
      </div>

      <div className="card space-y-4">
        <div className="label">{truco ? 'Truco Paulista' : '100 Pra Cada'}</div>
        {!truco && (
          <>
            <div><div className="label mb-1">Cronômetro do leilão: {timer}s</div>
              <input type="range" min={15} max={30} value={timer} disabled={!isHost} onChange={(e) => setTimer(+e.target.value)} onMouseUp={() => saveSettings({ timer })} onTouchEnd={() => saveSettings({ timer })} className="w-full accent-brand-500" /></div>
            <div><div className="label mb-1">Incremento mínimo</div>
              <select className="input" disabled={!isHost} value={inc} onChange={(e) => { setInc(+e.target.value); saveSettings({ increment: +e.target.value }) }}>
                {[0.5, 1, 2].map((v) => <option key={v} value={v}>R$ {v} mi</option>)}</select></div>
            <div><div className="label mb-1">Formato do campeonato</div>
              <select className="input" disabled={!isHost} value={mode} onChange={(e) => { setMode(e.target.value as 'league'); saveSettings({ mode: e.target.value }) }}>
                <option value="league">Pontos corridos</option><option value="knockout">Mata-mata</option></select></div>
            <p className="text-sm text-slate-400">Todos começam com <b className="text-brand-400">R$ 100 milhões</b> fictícios para montar o time.</p>
          </>
        )}
        {truco && <p className="text-sm text-slate-400">Jogo até 12 pontos, com vira e manilhas. {room.max_players === 4 ? 'Duplas: assentos 1 e 3 contra 2 e 4.' : 'Partida 1x1.'} Mão de onze e mão de ferro incluídas.</p>}
        {isHost ? (
          <button className="btn-primary w-full text-lg" disabled={busy || (truco ? !full : players.length < 2)}
            onClick={() => run(() => (truco ? callFn('truco-action', { roomId: room.id, type: 'start' }) : rpc('start_auction', { p_room: room.id })))}>
            {truco ? (full ? '▶ Iniciar partida' : `Aguardando jogadores (${players.length}/${room.max_players})`) : '▶ Iniciar leilão'}
          </button>
        ) : <div className="rounded-xl bg-pitch-700/60 p-3 text-center text-sm text-slate-300">Aguardando o anfitrião iniciar…</div>}
        <button className="btn-ghost w-full" onClick={() => run(() => rpc('leave_room', { p_room: room.id }).then(() => { location.href = '/' }))}>Sair da sala</button>
      </div>
    </div>
  )
}
