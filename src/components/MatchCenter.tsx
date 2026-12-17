import { useEffect, useMemo, useRef, useState } from 'react'
import { rpc } from '../lib/supabase'
import type { Match, Room, RoomPlayer, Scorer, Standing } from '../lib/types'
import { serverNow, useTick } from '../hooks/useServerClock'
import { Avatar, Tabs, useAction } from './Ui'

const MS_PER_MIN = 1200 // 90 min ≈ 108 s (igual ao servidor/views)
const minuteOf = (m: Match) => Math.max(0, Math.min(90, (serverNow() - new Date(m.starts_at).getTime()) / MS_PER_MIN))
const EV_ICON: Record<string, string> = { goal: '⚽', yellow: '🟨', red: '🟥', sub: '🔁', save: '🧤', miss: '💨', penalty: '🎯', freekick: '🥅', half: '⏸️', full: '🏁', kickoff: '🟢', tackle: '🛡️', penalties: '🎯' }

export function MatchCenter({ room, players, matches, standings, scorers, userId }: { room: Room; players: RoomPlayer[]; matches: Match[]; standings: Standing[]; scorers: Scorer[]; userId: string }) {
  useTick(250)
  const [tab, setTab] = useState<'jogos' | 'tabela' | 'artilharia' | 'historico'>('jogos')
  const [openId, setOpenId] = useState<string | null>(null)
  const { run } = useAction()
  const name = (id: string) => players.find((p) => p.user_id === id)?.profiles?.username ?? '—'
  const avatar = (id: string) => players.find((p) => p.user_id === id)?.profiles?.avatar_url
  const rounds = [...new Set(matches.map((m) => m.round))]
  const finished = (m: Match) => minuteOf(m) >= 90
  const allDone = matches.length > 0 && matches.every((m) => minuteOf(m) >= 90)
  const mine = matches.find((m) => (m.home === userId || m.away === userId) && minuteOf(m) < 90 && minuteOf(m) > 0)
    ?? matches.find((m) => (m.home === userId || m.away === userId) && minuteOf(m) === 0)
  useEffect(() => { if (!openId && mine) setOpenId(mine.id) }, [mine?.id])
  const open = matches.find((m) => m.id === openId)

  // campeão
  const champion = useMemo(() => {
    if (!allDone) return null
    if (room.settings.mode === 'knockout') { const f = matches.filter((m) => m.stage === 'final')[0]; return f?.winner ?? null }
    return standings[0]?.user_id ?? null
  }, [allDone, matches, standings, room.settings.mode])

  return (
    <div className="space-y-4">
      {champion && (
        <div className="card animate-pop border-amber-400/50 bg-gradient-to-r from-amber-500/20 to-transparent text-center">
          <div className="text-5xl">🏆</div><div className="font-display text-4xl font-extrabold text-amber-300">{name(champion)} é o campeão!</div>
          {room.host_id === userId && room.status !== 'finished' && <button className="btn-ghost mt-3" onClick={() => run(() => rpc('finish_room', { p_room: room.id }))}>Encerrar sala</button>}
        </div>
      )}
      <Tabs value={tab} onChange={setTab} tabs={[{ id: 'jogos', label: '📺 Ao vivo' }, { id: 'tabela', label: '📊 Classificação' }, { id: 'artilharia', label: '👟 Artilharia' }, { id: 'historico', label: '🗂 Histórico' }]} />

      {tab === 'jogos' && (
        <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
          <div className="space-y-3">
            {rounds.map((r) => (
              <div key={r}><div className="label mb-1">Rodada {r}{matches.find((m) => m.round === r)?.stage !== 'liga' ? ` · ${matches.find((m) => m.round === r)?.stage}` : ''}</div>
                <div className="space-y-1.5">
                  {matches.filter((m) => m.round === r).map((m) => {
                    const min = minuteOf(m); const sc = scoreAt(m, min)
                    return (
                      <button key={m.id} onClick={() => setOpenId(m.id)} className={`w-full rounded-xl border p-2.5 text-left transition ${openId === m.id ? 'border-brand-400 bg-brand-500/10' : 'border-white/10 bg-pitch-700/50 hover:bg-pitch-600'}`}>
                        <div className="flex items-center justify-between text-sm"><span className="truncate font-semibold">{name(m.home)}</span><b className="font-display text-xl">{min > 0 ? sc[0] : '-'}</b></div>
                        <div className="flex items-center justify-between text-sm"><span className="truncate font-semibold">{name(m.away)}</span><b className="font-display text-xl">{min > 0 ? sc[1] : '-'}</b></div>
                        <div className="mt-0.5 text-[11px] text-slate-400">{min <= 0 ? `Começa em ${Math.max(0, Math.ceil((new Date(m.starts_at).getTime() - serverNow()) / 1000))}s` : min >= 90 ? 'Encerrado' : `🔴 AO VIVO ${Math.floor(min)}'`}</div>
                      </button>
                    )
                  })}
                </div>
              </div>
            ))}
            {matches.length === 0 && <div className="card text-slate-400">Gerando partidas…</div>}
          </div>
          <div>{open ? <MatchViewer key={open.id} m={open} name={name} avatar={avatar} /> : <div className="card py-16 text-center text-slate-400">Selecione uma partida.</div>}</div>
        </div>
      )}
      {tab === 'tabela' && (room.settings.mode === 'knockout' ? <Bracket matches={matches} name={name} finished={finished} /> : <Table standings={standings} players={players} />)}
      {tab === 'artilharia' && (
        <div className="card"><table className="w-full text-sm"><thead className="label text-left"><tr><th className="py-1">#</th><th>Jogador</th><th>Time</th><th className="text-center">⚽</th><th className="text-center">🅰️</th></tr></thead><tbody>
          {scorers.map((s, i) => <tr key={s.player_id} className="border-t border-white/5"><td className="py-2">{i + 1}</td><td className="font-semibold">{s.name}</td><td>{name(s.user_id)}</td><td className="text-center font-bold text-brand-400">{s.goals}</td><td className="text-center">{s.assists}</td></tr>)}
          {scorers.length === 0 && <tr><td colSpan={5} className="py-4 text-slate-500">Nenhum gol marcado ainda.</td></tr>}</tbody></table></div>
      )}
      {tab === 'historico' && (
        <div className="card divide-y divide-white/5">
          {matches.filter(finished).reverse().map((m) => (
            <button key={m.id} className="flex w-full items-center justify-between py-2 text-left text-sm hover:text-brand-400" onClick={() => { setOpenId(m.id); setTab('jogos') }}>
              <span>R{m.round} · {name(m.home)} <b>{m.score_home} x {m.score_away}</b> {name(m.away)}{m.penalties ? ` (pên. ${m.penalties[0]}-${m.penalties[1]})` : ''}</span><span className="text-xs text-slate-500">ver →</span>
            </button>
          ))}
          {matches.filter(finished).length === 0 && <p className="py-3 text-slate-500">Nenhuma partida encerrada ainda.</p>}
        </div>
      )}
    </div>
  )
}

function scoreAt(m: Match, min: number): [number, number] {
  let s: [number, number] = [0, 0]
  for (const e of m.events) if (e.m <= min) s = e.score
  return s
}

function Table({ standings, players }: { standings: Standing[]; players: RoomPlayer[] }) {
  return (
    <div className="card overflow-x-auto"><table className="w-full min-w-[520px] text-sm"><thead className="label text-left"><tr><th className="py-1">#</th><th>Time</th><th className="text-center">P</th><th className="text-center">J</th><th className="text-center">V</th><th className="text-center">E</th><th className="text-center">D</th><th className="text-center">GP</th><th className="text-center">GC</th><th className="text-center">SG</th></tr></thead><tbody>
      {standings.map((s, i) => (
        <tr key={s.user_id} className={`border-t border-white/5 ${i === 0 && s.played > 0 ? 'bg-brand-500/10' : ''}`}>
          <td className="py-2">{i + 1}</td><td><span className="flex items-center gap-2 font-semibold"><Avatar size={22} url={players.find((p) => p.user_id === s.user_id)?.profiles?.avatar_url} name={s.username} />{s.username}</span></td>
          <td className="text-center font-bold text-brand-400">{s.points}</td><td className="text-center">{s.played}</td><td className="text-center">{s.wins}</td><td className="text-center">{s.draws}</td><td className="text-center">{s.losses}</td><td className="text-center">{s.goals_for}</td><td className="text-center">{s.goals_against}</td><td className="text-center">{s.goal_diff}</td>
        </tr>))}
    </tbody></table><p className="mt-2 text-xs text-slate-500">A tabela é atualizada conforme as partidas terminam.</p></div>
  )
}

function Bracket({ matches, name, finished }: { matches: Match[]; name: (id: string) => string; finished: (m: Match) => boolean }) {
  const rounds = [...new Set(matches.map((m) => m.round))]
  return (
    <div className="flex gap-4 overflow-x-auto">
      {rounds.map((r) => (
        <div key={r} className="min-w-[220px] space-y-3"><div className="label">{matches.find((m) => m.round === r)?.stage}</div>
          {matches.filter((m) => m.round === r).map((m) => (
            <div key={m.id} className="card p-3 text-sm">
              {[[m.home, m.score_home], [m.away, m.score_away]].map(([id, g]) => <div key={id as string} className={`flex justify-between ${finished(m) && m.winner === id ? 'font-bold text-brand-400' : ''}`}><span>{name(id as string)}</span><span>{finished(m) ? g : '-'}</span></div>)}
              {finished(m) && m.penalties && <div className="text-xs text-slate-400">Pênaltis {m.penalties[0]} x {m.penalties[1]}</div>}
            </div>))}
        </div>))}
    </div>
  )
}

/** Reprodução sincronizada: o minuto vem do relógio do servidor, todos veem o mesmo lance ao mesmo tempo. */
function MatchViewer({ m, name, avatar }: { m: Match; name: (id: string) => string; avatar: (id: string) => string | null | undefined }) {
  useTick(250)
  const min = minuteOf(m)
  const evs = m.events.filter((e) => e.m <= min)
  const score = evs.length ? evs[evs.length - 1].score : [0, 0]
  const lastGoal = [...evs].reverse().find((e) => e.type === 'goal')
  const [fx, setFx] = useState<{ text: string; team: number } | null>(null)
  const seenGoals = useRef<number | null>(null)
  const goals = evs.filter((e) => e.type === 'goal').length
  useEffect(() => {
    if (seenGoals.current === null) { seenGoals.current = goals; return }
    if (goals > seenGoals.current && lastGoal && min < 90) { setFx({ text: lastGoal.text, team: lastGoal.team ?? 0 }); const t = setTimeout(() => setFx(null), 2600); seenGoals.current = goals; return () => clearTimeout(t) }
    seenGoals.current = goals
  }, [goals])
  const cnt = (type: string[], team: 0 | 1) => evs.filter((e) => e.team === team && type.includes(e.type) && (e.type !== 'penalty' && e.type !== 'freekick')).length
  const shots = (t: 0 | 1) => cnt(['goal', 'save', 'miss'], t)
  const poss = Math.round(50 + (m.stats.possession[0] - 50) * Math.min(1, min / 25))
  const live = min > 0 && min < 90
  const mins = Math.floor(min)
  const over = min >= 90
  // estatísticas individuais calculadas a partir dos eventos já ocorridos
  const stat = useMemo(() => {
    const acc: Record<string, { goals: number; assists: number; yellow: number; red: number }> = {}
    for (const e of evs) {
      if (e.type === 'goal' && e.player) { (acc[e.player] ??= { goals: 0, assists: 0, yellow: 0, red: 0 }).goals++; if (e.assist) (acc[e.assist] ??= { goals: 0, assists: 0, yellow: 0, red: 0 }).assists++ }
      if ((e.type === 'yellow' || e.type === 'red') && e.player) (acc[e.player] ??= { goals: 0, assists: 0, yellow: 0, red: 0 })[e.type]++
    }
    return acc
  }, [evs.length])
  const rows = Object.entries(stat)

  return (
    <div className="space-y-3">
      <div className="card relative overflow-hidden">
        {fx && (
          <div className="pointer-events-none absolute inset-0 z-10 grid place-items-center bg-brand-500/20">
            <div className="animate-goal text-center"><div className="font-display text-7xl font-extrabold text-white drop-shadow-[0_0_24px_rgba(74,222,128,.9)] sm:text-8xl">GOOOOL!</div><div className="mx-4 text-sm font-semibold text-brand-400">{fx.text}</div></div>
            {Array.from({ length: 18 }).map((_, i) => <span key={i} className="absolute animate-ping text-2xl" style={{ left: `${(i * 53) % 100}%`, top: `${(i * 37) % 100}%`, animationDelay: `${i * 80}ms` }}>{i % 2 ? '⚽' : '✨'}</span>)}
          </div>
        )}
        <div className="flex items-center justify-between gap-2">
          <Team id={m.home} name={name} avatar={avatar} />
          <div className="text-center"><div className="font-display text-6xl font-extrabold tabular-nums sm:text-7xl">{score[0]} <span className="text-slate-500">:</span> {score[1]}</div>
            <div className={`text-sm font-bold ${live ? 'text-red-400' : 'text-slate-400'}`}>{min <= 0 ? 'Aguardando início' : over ? 'FIM DE JOGO' : `🔴 ${mins}'`}</div>
            {over && m.penalties && <div className="text-xs text-amber-300">Pênaltis: {m.penalties[0]} x {m.penalties[1]}</div>}</div>
          <Team id={m.away} name={name} avatar={avatar} right />
        </div>
        <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-pitch-950"><div className="h-full bg-brand-500 transition-all" style={{ width: `${(min / 90) * 100}%` }} /></div>
        <div className="mt-4 space-y-2 text-sm">
          <Bar label="Posse de bola" a={poss} b={100 - poss} suffix="%" />
          <Bar label="Finalizações" a={shots(0)} b={shots(1)} />
          <Bar label="No alvo" a={cnt(['goal', 'save'], 0)} b={cnt(['goal', 'save'], 1)} />
          <Bar label="Cartões amarelos" a={cnt(['yellow'], 0)} b={cnt(['yellow'], 1)} />
          <Bar label="Cartões vermelhos" a={cnt(['red'], 0)} b={cnt(['red'], 1)} />
          <Bar label="Substituições" a={cnt(['sub'], 0)} b={cnt(['sub'], 1)} />
        </div>
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        <div className="card"><div className="label mb-2">Narração</div>
          <div className="max-h-80 space-y-1.5 overflow-y-auto pr-1">
            {[...evs].reverse().map((e, i) => (
              <div key={i} className={`animate-slideup flex gap-2 rounded-lg px-2 py-1.5 text-sm ${e.type === 'goal' ? 'bg-brand-500/20 font-bold' : e.type === 'red' ? 'bg-red-500/15' : 'bg-pitch-700/40'}`}>
                <span className="w-9 shrink-0 text-xs text-slate-400">{e.m}'</span><span>{EV_ICON[e.type] ?? '•'}</span><span>{e.text}</span>
              </div>))}
            {evs.length === 0 && <p className="text-sm text-slate-500">A bola ainda não rolou…</p>}
          </div></div>
        <div className="card"><div className="label mb-2">Estatísticas individuais</div>
          <table className="w-full text-sm"><thead className="text-left text-xs text-slate-400"><tr><th>Jogador</th><th>⚽</th><th>🅰️</th><th>🟨</th><th>🟥</th>{over && <th>Nota</th>}</tr></thead><tbody>
            {rows.map(([id, s]) => <tr key={id} className="border-t border-white/5"><td className="py-1">{m.players[id]?.name}</td><td>{s.goals}</td><td>{s.assists}</td><td>{s.yellow}</td><td>{s.red}</td>{over && <td>{m.players[id]?.rating}</td>}</tr>)}
            {rows.length === 0 && <tr><td colSpan={6} className="py-2 text-slate-500">Sem registros ainda.</td></tr>}
          </tbody></table>
          {over && <div className="mt-3 label">Melhores em campo</div>}
          {over && Object.values(m.players).sort((a, b) => b.rating - a.rating).slice(0, 3).map((p, i) => <div key={i} className="flex justify-between text-sm"><span>{i + 1}. {p.name}</span><b className="text-brand-400">{p.rating}</b></div>)}
        </div>
      </div>
    </div>
  )
}

const Team = ({ id, name, avatar, right }: { id: string; name: (i: string) => string; avatar: (i: string) => string | null | undefined; right?: boolean }) => (
  <div className={`flex min-w-0 flex-1 flex-col items-center gap-1 ${right ? '' : ''}`}><Avatar size={56} url={avatar(id)} name={name(id)} /><div className="max-w-full truncate font-display text-xl font-bold">{name(id)}</div></div>
)
function Bar({ label, a, b, suffix = '' }: { label: string; a: number; b: number; suffix?: string }) {
  const t = a + b || 1
  return (
    <div><div className="flex justify-between text-xs"><b>{a}{suffix}</b><span className="text-slate-400">{label}</span><b>{b}{suffix}</b></div>
      <div className="flex h-1.5 gap-1"><div className="flex flex-1 justify-end overflow-hidden rounded-l bg-pitch-950"><div className="bg-brand-500 transition-all" style={{ width: `${(a / t) * 100}%` }} /></div><div className="flex-1 overflow-hidden rounded-r bg-pitch-950"><div className="h-full bg-white/70 transition-all" style={{ width: `${(b / t) * 100}%` }} /></div></div></div>
  )
}
