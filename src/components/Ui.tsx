import { createContext, useCallback, useContext, useState, type ReactNode } from 'react'
import { initials } from '../lib/format'

type Toast = { id: number; text: string; kind: 'ok' | 'err' }
const ToastCtx = createContext<(text: string, kind?: 'ok' | 'err') => void>(() => {})
export const useToast = () => useContext(ToastCtx)

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([])
  const push = useCallback((text: string, kind: 'ok' | 'err' = 'ok') => {
    const id = Date.now() + Math.random()
    setItems((x) => [...x.slice(-3), { id, text, kind }])
    setTimeout(() => setItems((x) => x.filter((t) => t.id !== id)), 4200)
  }, [])
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="fixed bottom-4 left-1/2 z-[100] flex w-[92vw] max-w-sm -translate-x-1/2 flex-col gap-2">
        {items.map((t) => (
          <div key={t.id} className={`animate-slideup rounded-xl px-4 py-3 text-sm font-medium shadow-xl ${t.kind === 'err' ? 'bg-red-600 text-white' : 'bg-brand-500 text-pitch-950'}`}>{t.text}</div>
        ))}
      </div>
    </ToastCtx.Provider>
  )
}

/** Executa uma ação assíncrona mostrando erros como toast. */
export function useAction() {
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const run = useCallback(async <T,>(fn: () => Promise<T>, okMsg?: string): Promise<T | undefined> => {
    setBusy(true)
    try { const r = await fn(); if (okMsg) toast(okMsg); return r } catch (e: any) { toast(e.message ?? 'Erro', 'err') } finally { setBusy(false) }
  }, [toast])
  return { run, busy }
}

export function Avatar({ url, name, size = 36, online }: { url?: string | null; name: string; size?: number; online?: boolean }) {
  return (
    <span className="relative inline-block shrink-0" style={{ width: size, height: size }}>
      {url ? <img src={url} alt={name} className="h-full w-full rounded-full bg-pitch-700 object-cover" /> :
        <span className="grid h-full w-full place-items-center rounded-full bg-pitch-600 text-xs font-bold">{initials(name)}</span>}
      {online !== undefined && <span className={`absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-pitch-800 ${online ? 'bg-brand-400' : 'bg-slate-500'}`} />}
    </span>
  )
}

export function Modal({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-4 backdrop-blur-sm" onClick={onClose}>
      <div className="card w-full max-w-md animate-pop" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-center justify-between"><h3 className="font-display text-2xl font-bold">{title}</h3><button onClick={onClose} className="text-slate-400 hover:text-white">✕</button></div>
        {children}
      </div>
    </div>
  )
}

export const Spinner = () => <div className="mx-auto h-8 w-8 animate-spin rounded-full border-4 border-white/10 border-t-brand-500" />
export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { id: T; label: string }[]; value: T; onChange: (t: T) => void }) {
  return (
    <div className="flex gap-1 overflow-x-auto rounded-xl bg-pitch-950/60 p-1">
      {tabs.map((t) => (
        <button key={t.id} onClick={() => onChange(t.id)} className={`whitespace-nowrap rounded-lg px-3.5 py-2 text-sm font-semibold transition ${value === t.id ? 'bg-brand-500 text-pitch-950' : 'text-slate-300 hover:bg-white/5'}`}>{t.label}</button>
      ))}
    </div>
  )
}
