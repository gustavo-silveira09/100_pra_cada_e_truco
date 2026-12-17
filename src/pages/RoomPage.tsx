import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useAuth } from '../hooks/useAuth'
import { useRoom } from '../hooks/useRoom'
import { Spinner, Tabs } from '../components/Ui'
import { Lobby } from '../components/Lobby'
import { Chat } from '../components/Chat'
import { Auction } from '../components/Auction'
import { LineupBuilder } from '../components/LineupBuilder'
import { MatchCenter } from '../components/MatchCenter'
import { TrucoTable } from '../components/TrucoTable'

const PHASE: Record<string, string> = { lobby: 'Lobby', auction: 'Leilão', lineup: 'Escalação', matches: 'Campeonato', playing: 'Em jogo', finished: 'Encerrada' }

export function RoomPage() {
  const { id } = useParams(); const { session } = useAuth(); const userId = session!.user.id
  const r = useRoom(id!, userId)
  const [view, setView] = useState<'jogo' | 'chat'>('jogo')

  if (r.missing) return <div className="card text-center"><p>Sala não encontrada ou você não participa dela.</p><Link to="/" className="btn-primary mt-3">Voltar</Link></div>
  if (!r.room || !r.loaded) return <div className="py-20"><Spinner /></div>
  const room = r.room
  const me = r.players.find((p) => p.user_id === userId)
  if (!me) return <div className="card text-center"><p>Você não faz parte desta sala.</p><Link to="/" className="btn-primary mt-3">Voltar</Link></div>

  let body: React.ReactNode
  if (room.game === 'truco') {
    body = room.status === 'lobby' || !r.truco ? <Lobby room={room} players={r.players} online={r.online} userId={userId} />
      : <TrucoTable room={room} players={r.players} state={r.truco.public_state} hand={r.hand} userId={userId} online={r.online} />
  } else if (room.status === 'lobby') body = <Lobby room={room} players={r.players} online={r.online} userId={userId} />
  else if (room.status === 'auction') body = <Auction room={room} players={r.players} lots={r.lots} bids={r.bids} squad={r.squad} txs={r.txs} userId={userId} />
  else if (room.status === 'lineup') body = <LineupBuilder room={room} players={r.players} squad={r.squad} lineups={r.lineups} userId={userId} />
  else body = <MatchCenter room={room} players={r.players} matches={r.matches} standings={r.standings} scorers={r.scorers} userId={userId} />

  const showSide = room.status !== 'lobby' || room.game === 'truco'
  return (
    <div className="space-y-4">
      {r.conn !== 'online' && <div className="sticky top-14 z-30 rounded-xl bg-amber-500 px-4 py-2 text-center text-sm font-bold text-black">{r.conn === 'offline' ? '⚠️ Conexão perdida — tentando reconectar…' : 'Conectando…'}</div>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div><Link to="/" className="text-sm text-slate-400 hover:text-white">← Salas</Link><h1 className="font-display text-3xl font-extrabold">{room.name} <span className="ml-1 rounded-full bg-brand-500/20 px-3 py-0.5 align-middle text-sm text-brand-400">{PHASE[room.status]}</span></h1></div>
        <div className="text-right text-xs text-slate-400">Código <b className="font-display text-xl tracking-widest text-brand-400">{room.code}</b><br />{r.players.length} jogadores · {[...r.online].length} online</div>
      </div>
      <div className="lg:hidden"><Tabs value={view} onChange={setView} tabs={[{ id: 'jogo', label: 'Jogo' }, { id: 'chat', label: '💬 Chat' }]} /></div>
      <div className={showSide ? 'grid gap-4 lg:grid-cols-[1fr_300px]' : ''}>
        <div className={view === 'chat' ? 'hidden lg:block' : ''}>{body}</div>
        {showSide && <div className={view === 'jogo' ? 'hidden lg:block' : ''}><div className="lg:sticky lg:top-20 lg:h-[calc(100vh-7rem)]"><Chat roomId={room.id} userId={userId} messages={r.messages} players={r.players} /></div></div>}
      </div>
      {!showSide && <Chat roomId={room.id} userId={userId} messages={r.messages} players={r.players} />}
    </div>
  )
}
