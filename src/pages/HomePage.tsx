import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { rpc, supabase } from '../lib/supabase'
import type { Profile, Room } from '../lib/types'
import { Avatar, Modal, Tabs, useAction } from '../components/Ui'
import { useAuth } from '../hooks/useAuth'

interface PubRoom { id: string; code: string; name: string; game: 'cem_pra_cada' | 'truco'; max_players: number; players: number; host_name: string }
const GAME = { cem_pra_cada: { label: '100 Pra Cada', icon: '⚽' }, truco: { label: 'Truco Paulista', icon: '🃏' } }
const STATUS: Record<string, string> = { lobby: 'No lobby', auction: 'Leilão', lineup: 'Escalação', matches: 'Partidas', playing: 'Em jogo', finished: 'Encerrada' }

export function HomePage() {
  const nav = useNavigate(); const { run, busy } = useAction(); const { profile } = useAuth()
  const [tab, setTab] = useState<'salas' | 'ranking'>('salas')
  const [pub, setPub] = useState<PubRoom[]>([]); const [mine, setMine] = useState<Room[]>([])
  const [filter, setFilter] = useState<'' | 'cem_pra_cada' | 'truco'>('')
  const [code, setCode] = useState(''); const [create, setCreate] = useState(false)
  const [ranking, setRanking] = useState<(Profile & { points: number })[]>([])

  const load = useCallback(async () => {
    const [{ data: p }, { data: m }] = await Promise.all([
      supabase.rpc('list_public_rooms', { p_game: filter || null }),
      supabase.from('rooms').select('*').neq('status', 'finished').order('created_at', { ascending: false }),
    ])
    setPub((p ?? []) as PubRoom[]); setMine((m ?? []) as Room[])
  }, [filter])
  useEffect(() => { load(); const i = setInterval(load, 5000); return () => clearInterval(i) }, [load])
  useEffect(() => { if (tab === 'ranking') supabase.from('ranking').select('*').order('points', { ascending: false }).order('goals_for', { ascending: false }).limit(50).then(({ data }) => setRanking((data ?? []) as any)) }, [tab])

  const join = (c: string) => run(async () => { const r = await rpc<Room>('join_room', { p_code: c }); nav(`/sala/${r.id}`) })

  return (
    <div className="space-y-5">
      <div className="card flex flex-wrap items-center justify-between gap-3 bg-gradient-to-r from-brand-600/20 to-transparent">
        <div><h2 className="font-display text-3xl font-extrabold">Fala, {profile?.username}! 👋</h2><p className="text-slate-300">Crie uma sala, mande o código para os amigos e bora jogar.</p></div>
        <div className="flex gap-2"><button className="btn-primary" onClick={() => setCreate(true)}>＋ Criar sala</button></div>
      </div>

      <Tabs value={tab} onChange={setTab} tabs={[{ id: 'salas', label: 'Salas' }, { id: 'ranking', label: '🏅 Ranking global' }]} />

      {tab === 'salas' && (
        <div className="grid gap-5 lg:grid-cols-3">
          <div className="space-y-5 lg:col-span-2">
            {mine.length > 0 && (
              <div><div className="label mb-2">Minhas salas (reconecte aqui)</div>
                <div className="grid gap-2 sm:grid-cols-2">
                  {mine.map((r) => (
                    <button key={r.id} onClick={() => nav(`/sala/${r.id}`)} className="card flex items-center gap-3 text-left transition hover:border-brand-500/60">
                      <span className="text-3xl">{GAME[r.game].icon}</span><div className="min-w-0 flex-1"><div className="truncate font-bold">{r.name}</div><div className="text-xs text-slate-400">{GAME[r.game].label} · {STATUS[r.status]} · {r.code}</div></div><span className="text-brand-400">Entrar →</span>
                    </button>))}
                </div></div>
            )}
            <div>
              <div className="mb-2 flex items-center justify-between"><div className="label">Salas públicas</div>
                <select className="input !w-auto !py-1.5 text-sm" value={filter} onChange={(e) => setFilter(e.target.value as any)}><option value="">Todos os jogos</option><option value="cem_pra_cada">100 Pra Cada</option><option value="truco">Truco</option></select></div>
              <div className="grid gap-2 sm:grid-cols-2">
                {pub.map((r) => (
                  <div key={r.id} className="card flex items-center gap-3"><span className="text-3xl">{GAME[r.game].icon}</span>
                    <div className="min-w-0 flex-1"><div className="truncate font-bold">{r.name}</div><div className="text-xs text-slate-400">{GAME[r.game].label} · {r.players}/{r.max_players} · de {r.host_name}</div></div>
                    <button className="btn-primary !px-3 !py-1.5 text-sm" disabled={busy} onClick={() => join(r.code)}>Entrar</button></div>))}
                {pub.length === 0 && <p className="text-slate-400">Nenhuma sala pública aberta. Que tal criar a primeira?</p>}
              </div>
            </div>
          </div>
          <div className="card h-fit space-y-3">
            <div className="label">Entrar com código</div>
            <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (code.trim()) join(code) }}>
              <input className="input text-center font-display text-2xl uppercase tracking-[0.3em]" maxLength={6} placeholder="ABC123" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} />
              <button className="btn-primary" disabled={busy}>Entrar</button>
            </form>
            <p className="text-xs text-slate-500">Salas privadas só aparecem para quem tem o código.</p>
          </div>
        </div>
      )}

      {tab === 'ranking' && (
        <div className="card overflow-x-auto"><table className="w-full min-w-[560px] text-sm"><thead className="label text-left"><tr><th className="py-1">#</th><th>Jogador</th><th className="text-center">Pts</th><th className="text-center">V</th><th className="text-center">E</th><th className="text-center">D</th><th className="text-center">Gols</th><th className="text-center">🏆</th><th className="text-center">Truco V/D</th></tr></thead><tbody>
          {ranking.map((p, i) => <tr key={p.id} className="border-t border-white/5"><td className="py-2">{i + 1}</td><td><span className="flex items-center gap-2 font-semibold"><Avatar size={24} url={p.avatar_url} name={p.username} />{p.username}</span></td><td className="text-center font-bold text-brand-400">{p.points}</td><td className="text-center">{p.wins}</td><td className="text-center">{p.draws}</td><td className="text-center">{p.losses}</td><td className="text-center">{p.goals_for}</td><td className="text-center">{p.titles}</td><td className="text-center">{p.truco_wins}/{p.truco_losses}</td></tr>)}
        </tbody></table></div>
      )}

      <CreateRoom open={create} onClose={() => setCreate(false)} onCreated={(id) => nav(`/sala/${id}`)} />
    </div>
  )
}

function CreateRoom({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (id: string) => void }) {
  const { run, busy } = useAction()
  const [game, setGame] = useState<'cem_pra_cada' | 'truco'>('cem_pra_cada'); const [name, setName] = useState(''); const [pub, setPub] = useState(true); const [max, setMax] = useState(6)
  const g = game === 'truco' ? 4 : max
  return (
    <Modal open={open} onClose={onClose} title="Criar sala">
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); run(async () => { const r = await rpc<Room>('create_room', { p_name: name, p_game: game, p_public: pub, p_max: game === 'truco' ? max : g, p_settings: {} }); onCreated(r.id) }) }}>
        <div className="grid grid-cols-2 gap-2">{(Object.keys(GAME) as (keyof typeof GAME)[]).map((k) => <button type="button" key={k} onClick={() => { setGame(k); setMax(k === 'truco' ? 4 : 6) }} className={`rounded-xl border p-3 text-center font-semibold ${game === k ? 'border-brand-400 bg-brand-500/15' : 'border-white/10'}`}><div className="text-3xl">{GAME[k].icon}</div>{GAME[k].label}</button>)}</div>
        <input className="input" placeholder="Nome da sala" value={name} onChange={(e) => setName(e.target.value)} required minLength={2} maxLength={40} />
        {game === 'cem_pra_cada'
          ? <label className="label">Participantes: {max}<input type="range" min={2} max={10} value={max} onChange={(e) => setMax(+e.target.value)} className="w-full accent-brand-500" /></label>
          : <label className="label">Modo<select className="input mt-1" value={max} onChange={(e) => setMax(+e.target.value)}><option value={2}>1 x 1</option><option value={4}>2 x 2 (duplas)</option></select></label>}
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={pub} onChange={(e) => setPub(e.target.checked)} className="accent-brand-500" /> Sala pública (aparece na lista)</label>
        <button className="btn-primary w-full" disabled={busy}>Criar sala</button>
      </form>
    </Modal>
  )
}
