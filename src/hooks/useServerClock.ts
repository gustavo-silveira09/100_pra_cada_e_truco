import { useEffect, useRef } from 'react'
import { supabase } from '../lib/supabase'

/** Offset entre o relógio do servidor e o local — todos os cronômetros usam o relógio do servidor. */
let offset = 0
export const serverNow = () => Date.now() + offset
export async function syncClock() {
  const t0 = Date.now()
  const { data } = await supabase.rpc('server_time')
  if (data) { const t1 = Date.now(); offset = new Date(data as string).getTime() + (t1 - t0) / 2 - t1 }
}
export function useServerClock() {
  const ok = useRef(false)
  useEffect(() => {
    if (!ok.current) { ok.current = true; syncClock() }
    const i = setInterval(syncClock, 60_000)
    return () => clearInterval(i)
  }, [])
}

/** Re-renderiza a cada `ms` milissegundos (para cronômetros). */
import { useState } from 'react'
export function useTick(ms = 200) {
  const [, set] = useState(0)
  useEffect(() => { const i = setInterval(() => set((x) => x + 1), ms); return () => clearInterval(i) }, [ms])
}
