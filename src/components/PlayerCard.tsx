import type { Player } from '../lib/types'
import { FLAG, money, ovrColor, POS_COLOR, POS_LABEL } from '../lib/format'

export function PlayerCard({ p, size = 'md', price, onClick, draggable, onDragStart, selected, dim }: {
  p: Player; size?: 'sm' | 'md' | 'lg'; price?: number | null; onClick?: () => void; draggable?: boolean
  onDragStart?: (e: React.DragEvent) => void; selected?: boolean; dim?: boolean
}) {
  const grad = ovrColor(p.overall)
  if (size === 'sm') {
    return (
      <div onClick={onClick} draggable={draggable} onDragStart={onDragStart}
        className={`flex cursor-pointer items-center gap-2 rounded-xl border bg-pitch-700/70 p-1.5 pr-2.5 text-left transition hover:bg-pitch-600 ${selected ? 'border-brand-400 ring-2 ring-brand-400/40' : 'border-white/10'} ${dim ? 'opacity-40' : ''}`}>
        <div className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-gradient-to-br font-display text-lg font-extrabold ${grad}`}>{p.overall}</div>
        <div className="min-w-0 flex-1 leading-tight">
          <div className="truncate text-sm font-semibold">{p.name}</div>
          <div className="text-[11px] text-slate-400"><span style={{ color: POS_COLOR[p.position] }} className="font-bold">{p.position}</span> · {FLAG[p.nationality] ?? '🏳️'} {p.age}a{price != null ? ` · ${money(price)}` : ''}</div>
        </div>
      </div>
    )
  }
  const big = size === 'lg'
  return (
    <div onClick={onClick} draggable={draggable} onDragStart={onDragStart}
      className={`relative overflow-hidden rounded-2xl border border-white/15 bg-gradient-to-b from-pitch-600 to-pitch-800 p-3 shadow-xl ${big ? 'w-full' : 'w-44'} ${onClick ? 'cursor-pointer hover:-translate-y-0.5' : ''} transition`}>
      <div className="absolute -right-6 -top-6 h-24 w-24 rounded-full bg-brand-500/10 blur-xl" />
      <div className="flex items-start justify-between">
        <div className={`rounded-lg bg-gradient-to-br px-2 py-1 text-center ${grad}`}>
          <div className={`font-display font-extrabold leading-none ${big ? 'text-5xl' : 'text-3xl'}`}>{p.overall}</div>
          <div className="text-[10px] font-bold">{p.position}</div>
        </div>
        <div className="text-right text-2xl">{FLAG[p.nationality] ?? '🏳️'}</div>
      </div>
      <img src={p.photo_url ?? ''} alt={p.name} className={`mx-auto my-2 rounded-full bg-pitch-900 object-cover ${big ? 'h-28 w-28' : 'h-20 w-20'}`} />
      <div className="text-center">
        <div className={`truncate font-display font-bold ${big ? 'text-2xl' : 'text-lg'}`}>{p.name}</div>
        <div className="text-xs text-slate-400">{POS_LABEL[p.position]} · {p.age} anos · {p.nationality}</div>
      </div>
      <div className="mt-2 grid grid-cols-3 gap-x-2 gap-y-1 text-center text-[11px]">
        {([['VEL', p.pace], ['FIN', p.shooting], ['PAS', p.passing], ['DRI', p.dribbling], ['DEF', p.defending], ['FÍS', p.physical]] as const).map(([k, v]) => (
          <div key={k} className="rounded bg-black/25 py-0.5"><span className="text-slate-400">{k}</span> <b className={v >= 80 ? 'text-brand-400' : ''}>{v}</b></div>
        ))}
      </div>
      {price != null && <div className="mt-2 rounded-lg bg-brand-500/15 py-1 text-center text-sm font-bold text-brand-400">{money(price)}</div>}
    </div>
  )
}
