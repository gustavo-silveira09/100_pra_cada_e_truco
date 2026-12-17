import { useEffect, useMemo, useRef, useState } from 'react'
import { rpc, supabase } from '../lib/supabase'
import type { Bid, Lot, Player, Room, RoomPlayer, SquadRow, Tx } from '../lib/types'
import { money, POS_LABEL } from '../lib/format'
import { serverNow, useTick } from '../hooks/useServerClock'
import { PlayerCard } from './PlayerCard'
import { Avatar, Tabs, useAction } from './Ui'

interface Props { room: Room; players: RoomPlayer[]; lots: Lot[]; bids: Bid[]; squad: SquadRow[]; txs: Tx[]; userId: string }

export function Auction({ room, players, lots, bids, squad, txs, userId }: Props) {
  useTick(150)
  const { run, busy } = useAction()
  const [tab, setTab] = useState<'leilao' | 'mercado' | 'elenco' | 'gastos'>('leilao')
  const lot = lots.find((l) => l.status === 'active')
  const me = players.find((p) => p.user_id === userId)
  const name = (id: string | null) => players.find((p) => p.user_id === id)?.profiles?.username ?? '—'
  const isHost = room.host_id === userId
  const remaining = lot?.ends_at ? Math.max(0, (new Date(lot.ends_at).getTime() - serverNow()) / 1000) : 0
  const total = room.settings.timer
  const min = lot ? (lot.current_bidder ? Number(lot.current_bid) + room.settings.increment : Number(lot.base_price)) : 0
  const [custom, setCustom] = useState('')
  const mySquad = squad.filter((s) => s.user_id === userId).length
  const done = lots.filter((l) => l.status === 'sold' || l.status === 'unsold').length

  // ao zerar o cronômetro, qualquer cliente tenta fechar o lote (idempotente no servidor)
  const closing = useRef('')
  useEffect(() => {
    if (!lot || remaining > 0) { closing.current = ''; return }
    const key = lot.id + (lot.ends_at ?? '')
    if (closing.current === key) return
    closing.current = key
    const delay = 150 + Math.random() * 600
    const t = setTimeout(() => { rpc('close_lot', { p_lot: lot.id }).catch(() => { closing.current = '' }) }, delay)
    return () => clearTimeout(t)
  }, [lot?.id, lot?.ends_at, remaining <= 0])

  // animação: "VENDIDO" quando um lote acaba de ser vendido
  const lastSold = [...lots].filter((l) => l.status === 'sold' || l.status === 'unsold').sort((a, b) => b.order_idx - a.order_idx)[0]
  const [flash, setFlash] = useState<Lot | null>(null)
  const seen = useRef<string | null>(null)
  useEffect(() => {
    if (!lastSold) return
    if (seen.current === null) { seen.current = lastSold.id; return }
    if (seen.current !== lastSold.id) { seen.current = lastSold.id; setFlash(lastSold); const t = setTimeout(() => setFlash(null), 2600); return () => clearTimeout(t) }
  }, [lastSold?.id])

  const bump = useRef(0); const prevBid = useRef<number | null>(null)
  if (lot && prevBid.current !== lot.current_bid) { prevBid.current = lot.current_bid; bump.current++ }
  const bid = (amount: number) => lot && run(() => rpc('place_bid', { p_lot: lot.id, p_amount: amount }))
  const lotBids = bids.filter((b) => b.lot_id === lot?.id)
  const pct = Math.min(100, (remaining / total) * 100)
  const hot = remaining <= 5
  const iAmTop = lot?.current_bidder === userId

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs value={tab} onChange={setTab} tabs={[{ id: 'leilao', label: '🔨 Leilão' }, { id: 'mercado', label: '📋 Mercado' }, { id: 'elenco', label: '👕 Meu elenco' }, { id: 'gastos', label: '💸 Gastos' }]} />
        <div className="card flex items-center gap-4 py-2">
          <div><div className="label">Meu saldo</div><div key={me?.balance} className="animate-bump font-display text-3xl font-extrabold text-brand-400">{money(me?.balance)}</div></div>
          <div className="text-xs text-slate-400">Elenco {mySquad}/{room.settings.max_squad}<br />Lote {Math.min(done + 1, lots.length)}/{lots.length}</div>
        </div>
      </div>

      {tab === 'leilao' && (
        <div className="grid gap-4 lg:grid-cols-3">
          <div className="relative lg:col-span-2">
            {lot?.players ? (
              <div className={`card relative overflow-hidden ${hot ? 'animate-glow' : ''}`}>
                <div className="grid gap-5 sm:grid-cols-[220px_1fr]">
                  <PlayerCard p={lot.players} size="lg" />
                  <div className="flex flex-col justify-between gap-4">
                    <div>
                      <div className="flex items-end justify-between">
                        <div><div className="label">Tempo</div><div className={`font-display text-6xl font-extrabold tabular-nums ${hot ? 'text-red-400' : ''}`}>{remaining.toFixed(1)}s</div></div>
                        <div className="text-right"><div className="label">Valor inicial</div><div className="font-bold">{money(lot.base_price)}</div></div>
                      </div>
                      <div className="mt-2 h-3 overflow-hidden rounded-full bg-pitch-950"><div className={`h-full rounded-full transition-all duration-200 ${hot ? 'bg-red-500' : 'bg-brand-500'}`} style={{ width: `${pct}%` }} /></div>
                    </div>
                    <div className={`rounded-2xl border p-4 ${iAmTop ? 'border-brand-400 bg-brand-500/10' : 'border-white/10 bg-pitch-900/60'}`}>
                      <div className="label">Maior lance</div>
                      <div key={bump.current} className="animate-bump font-display text-5xl font-extrabold text-brand-400">{lot.current_bidder ? money(lot.current_bid) : 'Sem lances'}</div>
                      {lot.current_bidder && <div className="mt-1 flex items-center gap-2 text-sm"><Avatar size={22} url={players.find((p) => p.user_id === lot.current_bidder)?.profiles?.avatar_url} name={name(lot.current_bidder)} /> <b>{iAmTop ? 'Você está vencendo!' : name(lot.current_bidder)}</b></div>}
                    </div>
                    <div>
                      <div className="grid grid-cols-4 gap-2">
                        {[0, 0.5, 1, 2].map((add, i) => {
                          const v = Math.round((min + (i === 0 ? 0 : add === 0.5 ? room.settings.increment : add * 2)) * 10) / 10
                          return <button key={i} className="btn-primary px-1 text-sm sm:text-base" disabled={busy || remaining <= 0 || iAmTop || v > Number(me?.balance ?? 0)} onClick={() => bid(v)}>{money(v).replace('R$ ', '')}</button>
                        })}
                      </div>
                      <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); const v = parseFloat(custom.replace(',', '.')); if (v) { bid(v); setCustom('') } }}>
                        <input className="input" inputMode="decimal" placeholder={`Outro valor (mín. ${min})`} value={custom} onChange={(e) => setCustom(e.target.value)} />
                        <button className="btn-ghost" disabled={busy || remaining <= 0 || iAmTop}>Dar lance</button>
                      </form>
                      <p className="mt-1 text-xs text-slate-500">Lances nos últimos 5s reiniciam o cronômetro para 8s. Validação 100% no servidor.</p>
                    </div>
                  </div>
                </div>
              </div>
            ) : <div className="card py-16 text-center text-slate-400">Leilão encerrado. Aguardando a fase de escalação…</div>}
            {flash && (
              <div className="pointer-events-none absolute inset-0 z-10 grid place-items-center rounded-2xl bg-black/60">
                <div className="animate-stamp rounded-2xl border-4 border-brand-400 px-8 py-4 text-center font-display text-5xl font-extrabold text-brand-400">
                  {flash.status === 'sold' ? 'VENDIDO!' : 'SEM LANCES'}
                  <div className="text-lg text-white">{flash.players?.name}{flash.status === 'sold' ? ` → ${name(flash.winner)} por ${money(flash.sold_price)}` : ''}</div>
                </div>
              </div>
            )}
            {isHost && <button className="btn-ghost mt-3 text-sm" onClick={() => confirm('Encerrar o leilão agora e ir para a escalação?') && run(() => rpc('end_auction', { p_room: room.id }))}>⏹ Encerrar leilão (anfitrião)</button>}
          </div>

          <div className="space-y-4">
            <div className="card">
              <div className="label mb-2">Participantes</div>
              <div className="space-y-2">
                {players.map((p) => (
                  <div key={p.user_id} className={`flex items-center gap-2 rounded-xl p-2 ${p.user_id === lot?.current_bidder ? 'bg-brand-500/15' : 'bg-pitch-700/50'}`}>
                    <Avatar size={28} url={p.profiles?.avatar_url} name={p.profiles?.username ?? '?'} />
                    <div className="min-w-0 flex-1 truncate text-sm font-semibold">{p.profiles?.username}</div>
                    <div className="text-right text-xs"><div className="font-bold text-brand-400">{money(p.balance)}</div><div className="text-slate-400">{squad.filter((s) => s.user_id === p.user_id).length} jog.</div></div>
                  </div>
                ))}
              </div>
            </div>
            <div className="card">
              <div className="label mb-2">Lances</div>
              <div className="max-h-56 space-y-1 overflow-y-auto text-sm">
                {lotBids.length === 0 && <p className="text-slate-500">Nenhum lance neste jogador.</p>}
                {lotBids.map((b) => <div key={b.id} className="flex justify-between animate-slideup"><span>{name(b.user_id)}</span><b className="text-brand-400">{money(b.amount)}</b></div>)}
              </div>
            </div>
          </div>
        </div>
      )}
      {tab === 'mercado' && <Market lots={lots} name={name} />}
      {tab === 'elenco' && <Squad squad={squad.filter((s) => s.user_id === userId)} />}
      {tab === 'gastos' && (
        <div className="card">
          <div className="label mb-2">Histórico de gastos da sala</div>
          <div className="divide-y divide-white/5">
            {txs.length === 0 && <p className="py-4 text-slate-500">Ainda não houve compras.</p>}
            {txs.map((t) => <div key={t.id} className="flex justify-between py-2 text-sm"><span><b>{name(t.user_id)}</b> · {t.description}</span><span className="font-bold text-red-300">− {money(t.amount)}</span></div>)}
          </div>
        </div>
      )}
    </div>
  )
}

function Squad({ squad }: { squad: SquadRow[] }) {
  const order = ['GOL', 'ZAG', 'LAT', 'VOL', 'MEI', 'PON', 'ATA']
  return (
    <div className="space-y-4">
      {order.map((pos) => {
        const list = squad.filter((s) => s.players?.position === pos)
        return (
          <div key={pos}><div className="label mb-1">{POS_LABEL[pos]}s ({list.length})</div>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{list.map((s) => s.players && <PlayerCard key={s.player_id} p={s.players} size="sm" price={s.price} />)}</div>
          </div>
        )
      })}
      {squad.length === 0 && <p className="card text-slate-400">Você ainda não comprou ninguém.</p>}
    </div>
  )
}

/** Mercado: catálogo completo com filtros; mostra o status de cada jogador no leilão da sala. */
function Market({ lots, name }: { lots: Lot[]; name: (id: string | null) => string }) {
  const [all, setAll] = useState<Player[]>([])
  const [pos, setPos] = useState('TODOS'); const [minOvr, setMinOvr] = useState(0); const [maxAge, setMaxAge] = useState(45); const [maxPrice, setMaxPrice] = useState(60); const [q, setQ] = useState('')
  useEffect(() => { supabase.from('players').select('*').order('overall', { ascending: false }).then(({ data }) => setAll((data ?? []) as Player[])) }, [])
  const lotOf = useMemo(() => new Map(lots.map((l) => [l.player_id, l])), [lots])
  const list = all.filter((p) => lotOf.has(p.id) && (pos === 'TODOS' || p.position === pos) && p.overall >= minOvr && p.age <= maxAge && Number(p.base_price) <= maxPrice && p.name.toLowerCase().includes(q.toLowerCase()))
  return (
    <div className="space-y-3">
      <div className="card grid gap-3 sm:grid-cols-5">
        <input className="input" placeholder="Buscar nome…" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="input" value={pos} onChange={(e) => setPos(e.target.value)}><option value="TODOS">Todas as posições</option>{Object.entries(POS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <label className="label">Overall mín. {minOvr}<input type="range" min={0} max={90} value={minOvr} onChange={(e) => setMinOvr(+e.target.value)} className="w-full accent-brand-500" /></label>
        <label className="label">Idade máx. {maxAge}<input type="range" min={18} max={45} value={maxAge} onChange={(e) => setMaxAge(+e.target.value)} className="w-full accent-brand-500" /></label>
        <label className="label">Preço máx. R$ {maxPrice} mi<input type="range" min={0} max={60} value={maxPrice} onChange={(e) => setMaxPrice(+e.target.value)} className="w-full accent-brand-500" /></label>
      </div>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {list.map((p) => {
          const l = lotOf.get(p.id)!
          return (
            <div key={p.id} className="relative">
              <PlayerCard p={p} size="sm" price={Number(p.base_price)} dim={l.status === 'sold' || l.status === 'unsold'} />
              <span className="absolute right-2 top-2 rounded-full bg-black/60 px-2 py-0.5 text-[10px] font-bold">
                {l.status === 'sold' ? `VENDIDO · ${name(l.winner)}` : l.status === 'active' ? '🔨 EM LEILÃO' : l.status === 'unsold' ? 'SEM LANCES' : `#${l.order_idx}`}
              </span>
            </div>
          )
        })}
      </div>
      {list.length === 0 && <p className="text-slate-400">Nenhum jogador com esses filtros.</p>}
    </div>
  )
}
