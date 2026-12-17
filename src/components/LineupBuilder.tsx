import { useEffect, useMemo, useRef, useState } from 'react'
import { rpc } from '../lib/supabase'
import type { Lineup, Player, Room, RoomPlayer, SquadRow, Strategy } from '../lib/types'
import { FORMATIONS, fit, slotRoles, teamOverall, chemistry, type Role } from '../../supabase/functions/_shared/sim'
import { POS_COLOR, POS_LABEL, ovrColor } from '../lib/format'
import { callFn } from '../lib/supabase'
import { PlayerCard } from './PlayerCard'
import { Avatar, useAction, useToast } from './Ui'

const STRATS: { id: Strategy; label: string }[] = [
  { id: 'equilibrada', label: 'Equilibrada' }, { id: 'ofensiva', label: 'Ofensiva' }, { id: 'defensiva', label: 'Defensiva' }, { id: 'contra-ataque', label: 'Contra-ataque' }, { id: 'posse', label: 'Posse de bola' },
]

export function LineupBuilder({ room, players, squad, lineups, userId }: { room: Room; players: RoomPlayer[]; squad: SquadRow[]; lineups: Lineup[]; userId: string }) {
  const mine = lineups.find((l) => l.user_id === userId)
  const roster = useMemo(() => squad.filter((s) => s.user_id === userId && s.players).map((s) => s.players!) as Player[], [squad, userId])
  const byId = useMemo(() => new Map(roster.map((p) => [p.id, p])), [roster])
  const { run, busy } = useAction()
  const toast = useToast()
  const [formation, setFormation] = useState(mine?.formation ?? '4-3-3')
  const [slots, setSlots] = useState<(string | null)[]>(mine?.slots?.length === 11 ? mine.slots : new Array(11).fill(null))
  const [bench, setBench] = useState<string[]>(mine?.bench ?? [])
  const [captain, setCaptain] = useState<string | null>(mine?.captain ?? null)
  const [fk, setFk] = useState<string | null>(mine?.fk_taker ?? null)
  const [pk, setPk] = useState<string | null>(mine?.pk_taker ?? null)
  const [strategy, setStrategy] = useState<Strategy>(mine?.strategy ?? 'equilibrada')
  const [ready, setReady] = useState(mine?.ready ?? false)
  const [picked, setPicked] = useState<string | null>(null) // seleção por toque (mobile)
  const [filter, setFilter] = useState<'TODOS' | Role>('TODOS')
  const isHost = room.host_id === userId
  const dirty = useRef(false)

  const roles = slotRoles(formation)
  const lines = FORMATIONS[formation]
  const used = new Set([...slots, ...bench].filter(Boolean) as string[])
  const starters = slots.map((id) => (id ? byId.get(id) ?? null : null))
  const complete = starters.every(Boolean)
  const ovr = complete ? teamOverall({ formation, starters: starters as Player[], captainId: captain }) : null
  const chem = complete ? chemistry({ formation, starters: starters as Player[], captainId: captain } as any) : null
  const missingRoles = roles.map((r, i) => (slots[i] ? null : r)).filter(Boolean) as Role[]

  // auto-salvar (rascunho) com debounce; "Pronto" confirma
  const save = (isReady: boolean) => rpc('save_lineup', { p_room: room.id, p_formation: formation, p_slots: slots, p_bench: bench, p_captain: captain, p_fk: fk, p_pk: pk, p_strategy: strategy, p_ready: isReady })
  useEffect(() => {
    if (!dirty.current) return
    const t = setTimeout(() => { save(false).then(() => setReady(false)).catch(() => {}) }, 700)
    return () => clearTimeout(t)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [formation, slots, bench, captain, fk, pk, strategy])
  const touch = () => { dirty.current = true }

  const changeFormation = (f: string) => {
    touch(); setFormation(f)
    // mantém quem já está escalado e tenta realocar por posição natural
    const newRoles = slotRoles(f); const pool = starters.filter(Boolean) as Player[]; const next: (string | null)[] = new Array(11).fill(null)
    newRoles.forEach((r, i) => { const idx = pool.findIndex((p) => p.position === r); if (idx >= 0) { next[i] = pool[idx].id; pool.splice(idx, 1) } })
    newRoles.forEach((r, i) => { if (!next[i] && pool.length) { const best = pool.sort((a, b) => fit(b, r) - fit(a, r))[0]; next[i] = best.id; pool.splice(pool.indexOf(best), 1) } })
    setSlots(next); setBench((b) => [...b, ...pool.map((p) => p.id)].slice(0, 7))
  }

  const remove = (id: string) => { setSlots((s) => s.map((x) => (x === id ? null : x))); setBench((b) => b.filter((x) => x !== id)) }
  const putSlot = (i: number, id: string) => {
    touch()
    const s = slots.slice(); let b = bench.filter((x) => x !== id)
    const prev = s[i]; const from = s.indexOf(id)
    if (from >= 0) s[from] = prev ?? null          // troca de posição entre titulares
    else if (prev && b.length < 7) b = [...b, prev] // quem saiu vai para o banco
    s[i] = id
    setSlots(s); setBench(b); setPicked(null)
  }
  const putBench = (id: string) => { touch(); if (bench.length >= 7 && !bench.includes(id)) return toast('Máximo de 7 reservas', 'err'); remove(id); setBench((b) => [...b.filter((x) => x !== id), id]); setPicked(null) }
  const onDropSlot = (i: number) => (e: React.DragEvent) => { e.preventDefault(); const id = e.dataTransfer.getData('text/plain'); if (id) putSlot(i, id) }
  const drag = (id: string) => (e: React.DragEvent) => e.dataTransfer.setData('text/plain', id)
  const autoFill = () => {
    touch(); const pool = roster.slice(); const next: (string | null)[] = new Array(11).fill(null)
    const order = roles.map((r, i) => ({ r, i })).sort((a) => (a.r === 'GOL' ? -1 : 1))
    for (const { r, i } of order) { const best = pool.sort((a, b) => b.overall * fit(b, r) - a.overall * fit(a, r))[0]; if (best) { next[i] = best.id; pool.splice(pool.indexOf(best), 1) } }
    setSlots(next); setBench(pool.sort((a, b) => b.overall - a.overall).slice(0, 7).map((p) => p.id))
    const cap = (next.map((id) => id && byId.get(id)).filter(Boolean) as Player[]).sort((a, b) => b.overall - a.overall)[0]
    setCaptain(cap?.id ?? null)
  }
  const confirm = () => run(async () => { await save(true); setReady(true); dirty.current = false }, 'Escalação confirmada!')
  const unready = () => run(async () => { await save(false); setReady(false) })

  let slotIdx = 0
  const readyCount = lineups.filter((l) => l.ready).length
  const available = roster.filter((p) => !used.has(p.id) && (filter === 'TODOS' || p.position === filter)).sort((a, b) => b.overall - a.overall)

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
      <div className="space-y-3">
        <div className="card grid gap-3 sm:grid-cols-4">
          <label className="label">Formação<select className="input mt-1" value={formation} onChange={(e) => changeFormation(e.target.value)}>{Object.keys(FORMATIONS).map((f) => <option key={f}>{f}</option>)}</select></label>
          <label className="label">Estratégia<select className="input mt-1" value={strategy} onChange={(e) => { touch(); setStrategy(e.target.value as Strategy) }}>{STRATS.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select></label>
          <div className="sm:col-span-2 flex items-center justify-around rounded-xl bg-pitch-950/60 py-2 text-center">
            <div><div className="label">Overall do time</div><div className="font-display text-4xl font-extrabold text-brand-400">{ovr ?? '—'}</div></div>
            <div><div className="label">Entrosamento</div><div className="font-display text-4xl font-extrabold">{chem ? Math.round((chem - 0.94) / 0.11 * 100) : '—'}<span className="text-lg">%</span></div></div>
            <div><div className="label">Faltam</div><div className="font-display text-4xl font-extrabold text-amber-400">{missingRoles.length}</div></div>
          </div>
        </div>

        <div className="pitch relative rounded-2xl border-2 border-white/20 p-2 sm:p-4" style={{ minHeight: 560 }}>
          <div className="pointer-events-none absolute inset-3 rounded-xl border border-white/30" /><div className="pointer-events-none absolute left-1/2 top-1/2 h-24 w-24 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/30" />
          <div className="relative flex h-full flex-col-reverse justify-between gap-2" style={{ minHeight: 540 }}>
            {lines.map((line, li) => (
              <div key={li} className="flex justify-around">
                {line.map((role) => {
                  const i = slotIdx++; const p = starters[i]; const f = p ? fit(p, role) : 1
                  return (
                    <div key={i} onDragOver={(e) => e.preventDefault()} onDrop={onDropSlot(i)} onClick={() => (picked ? putSlot(i, picked) : p && setPicked(p.id))}
                      className={`relative flex w-[72px] cursor-pointer flex-col items-center sm:w-24 ${picked && p?.id === picked ? 'scale-110' : ''}`}>
                      {p ? (
                        <div draggable onDragStart={drag(p.id)} className="flex flex-col items-center">
                          <div className={`relative grid h-14 w-14 place-items-center rounded-full border-2 bg-gradient-to-br font-display text-2xl font-extrabold shadow-lg sm:h-16 sm:w-16 ${ovrColor(p.overall)} ${f < 1 ? 'border-amber-400' : 'border-white'}`}>
                            {Math.round(p.overall * f)}
                            {captain === p.id && <span className="absolute -right-1 -top-1 grid h-5 w-5 place-items-center rounded-full bg-black text-[10px] font-bold text-white">C</span>}
                            {pk === p.id && <span className="absolute -left-1 -top-1 text-[11px]">🎯</span>}{fk === p.id && <span className="absolute -bottom-1 -left-1 text-[11px]">🥅</span>}
                          </div>
                          <div className="mt-1 max-w-full truncate rounded bg-black/60 px-1.5 text-[11px] font-semibold">{p.name.split(' ').slice(-1)[0]}</div>
                          {f < 1 && <div className="text-[9px] font-bold text-amber-300">fora de posição</div>}
                        </div>
                      ) : (
                        <div className="grid h-14 w-14 place-items-center rounded-full border-2 border-dashed border-red-300/80 bg-black/30 text-xs font-bold sm:h-16 sm:w-16" style={{ color: POS_COLOR[role] }}>{role}</div>
                      )}
                    </div>
                  )
                })}
              </div>
            ))}
          </div>
        </div>
        {missingRoles.length > 0 && <div className="rounded-xl border border-amber-400/40 bg-amber-400/10 p-3 text-sm text-amber-200">Posições sem jogador: {missingRoles.map((r) => POS_LABEL[r]).join(', ')}</div>}

        <div className="card" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); const id = e.dataTransfer.getData('text/plain'); if (id) putBench(id) }}>
          <div className="label mb-2">Banco de reservas ({bench.length}/7) — solte aqui ou toque no jogador e depois aqui</div>
          <div className="grid gap-2 sm:grid-cols-2">
            {bench.map((id) => byId.get(id)).filter(Boolean).map((p) => <div key={p!.id} onClick={() => setPicked(p!.id)}><PlayerCard p={p!} size="sm" draggable onDragStart={drag(p!.id)} selected={picked === p!.id} /></div>)}
          </div>
          {picked && !bench.includes(picked) && <button className="btn-ghost mt-2 text-sm" onClick={() => putBench(picked)}>Mandar para o banco</button>}
        </div>

        <div className="card grid gap-3 sm:grid-cols-3">
          {([['Capitão', captain, setCaptain], ['Cobrador de faltas', fk, setFk], ['Cobrador de pênaltis', pk, setPk]] as const).map(([label, val, set]) => (
            <label key={label} className="label">{label}
              <select className="input mt-1 normal-case" value={val ?? ''} onChange={(e) => { touch(); (set as (v: string | null) => void)(e.target.value || null) }}>
                <option value="">Automático</option>{(starters.filter(Boolean) as Player[]).map((p) => <option key={p.id} value={p.id}>{p.name} ({p.overall})</option>)}
              </select>
            </label>
          ))}
        </div>
      </div>

      <div className="space-y-3">
        <div className="card">
          <div className="mb-2 flex gap-2"><button className="btn-ghost flex-1 text-sm" onClick={autoFill}>⚡ Preencher auto</button><button className="btn-ghost flex-1 text-sm" onClick={() => { touch(); setSlots(new Array(11).fill(null)); setBench([]) }}>Limpar</button></div>
          {ready ? <button className="btn-ghost w-full" onClick={unready} disabled={busy}>✅ Confirmado — toque para editar</button>
            : <button className="btn-primary w-full" onClick={confirm} disabled={busy || !complete}>{complete ? 'Confirmar escalação' : 'Complete os 11 titulares'}</button>}
          <div className="mt-3 space-y-1">
            {players.map((p) => <div key={p.user_id} className="flex items-center gap-2 text-sm"><Avatar size={20} url={p.profiles?.avatar_url} name={p.profiles?.username ?? '?'} /><span className="flex-1 truncate">{p.profiles?.username}</span><span>{lineups.find((l) => l.user_id === p.user_id)?.ready || (p.user_id === userId && ready) ? '✅' : '⏳'}</span></div>)}
          </div>
          {isHost && (
            <div className="mt-3 border-t border-white/10 pt-3">
              <button className="btn-primary w-full" disabled={busy} onClick={() => { if (readyCount < players.length && !window.confirm('Nem todos confirmaram. Quem não confirmou terá escalação automática. Continuar?')) return; run(() => callFn('simulate-room', { roomId: room.id, mode: room.settings.mode }), 'Campeonato gerado!') }}>
                ⚽ Iniciar campeonato ({room.settings.mode === 'knockout' ? 'mata-mata' : 'pontos corridos'})
              </button>
            </div>
          )}
        </div>
        <div className="card">
          <div className="label mb-2">Meu elenco ({roster.length}) — arraste para o campo</div>
          <div className="mb-2 flex flex-wrap gap-1">{(['TODOS', 'GOL', 'ZAG', 'LAT', 'VOL', 'MEI', 'PON', 'ATA'] as const).map((f) => <button key={f} onClick={() => setFilter(f)} className={`rounded-full px-2.5 py-1 text-xs font-bold ${filter === f ? 'bg-brand-500 text-pitch-950' : 'bg-pitch-700'}`}>{f}</button>)}</div>
          <div className="max-h-[520px] space-y-1.5 overflow-y-auto pr-1">
            {available.map((p) => <PlayerCard key={p.id} p={p} size="sm" draggable onDragStart={drag(p.id)} selected={picked === p.id} onClick={() => setPicked(picked === p.id ? null : p.id)} />)}
            {available.length === 0 && <p className="text-sm text-slate-500">Todos os jogadores desta posição já estão escalados.</p>}
          </div>
        </div>
      </div>
    </div>
  )
}
