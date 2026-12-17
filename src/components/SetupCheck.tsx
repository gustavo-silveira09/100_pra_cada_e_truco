import { useEffect, useState } from 'react'
import { configured, supabase } from '../lib/supabase'

type Check = { label: string; ok: boolean | null; hint?: string }
const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

/** Diagnóstico de instalação: mostra exatamente o que falta (env, migrations, seed, funções). */
export function SetupCheck({ title = 'Diagnóstico da instalação', extra }: { title?: string; extra?: React.ReactNode }) {
  const [checks, setChecks] = useState<Check[]>([])
  const run = async () => {
    const out: Check[] = []
    out.push({ label: 'VITE_SUPABASE_URL definida', ok: Boolean(url), hint: 'Crie .env.local (local) ou as variáveis de ambiente no Vercel e REINICIE o `npm run dev`/faça novo deploy.' })
    out.push({ label: 'VITE_SUPABASE_ANON_KEY definida', ok: Boolean(key), hint: 'Use a chave "anon public" em Project Settings > API (não a service_role).' })
    out.push({ label: 'URL no formato https://xxxx.supabase.co', ok: Boolean(url && /^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(url)), hint: 'Sem /rest/v1 no final e sem aspas.' })
    if (configured) {
      let reach = false
      try { const r = await fetch(`${url}/auth/v1/settings`, { headers: { apikey: key! } }); reach = r.ok } catch { /* offline */ }
      out.push({ label: 'Projeto Supabase acessível (URL + chave válidas)', ok: reach, hint: 'Confira URL/chave e se o projeto não está pausado (projetos gratuitos pausam por inatividade).' })
      if (reach) {
        const t = await supabase.from('profiles').select('id', { head: true, count: 'exact' })
        out.push({ label: 'Tabelas criadas (migration 0001)', ok: !t.error, hint: 'Rode supabase/migrations/0001_schema.sql no SQL Editor. ' + (t.error?.message ?? '') })
        const f = await supabase.rpc('finish_room', { p_room: '00000000-0000-0000-0000-000000000000' })
        out.push({ label: 'Funções 0002 instaladas', ok: !(f.error?.message ?? '').includes('Could not find'), hint: 'Rode 0002_finish_room.sql.' })
        const e = await supabase.rpc('ensure_profile')
        out.push({ label: 'Função 0003 instalada (ensure_profile)', ok: !(e.error?.message ?? '').includes('Could not find'), hint: 'Rode 0003_ensure_profile.sql.' })
        const p = await supabase.from('players').select('id', { head: true, count: 'exact' })
        out.push({ label: 'Jogadores carregados (seed.sql)', ok: !p.error && (p.count ?? 0) > 0, hint: 'Rode supabase/seed.sql no SQL Editor.' })
      }
    }
    setChecks(out)
  }
  useEffect(() => { run() }, [])
  return (
    <div className="card max-w-xl text-left">
      <h1 className="font-display text-3xl font-bold">{title}</h1>
      {extra}
      <ul className="mt-3 space-y-2 text-sm">
        {checks.map((c) => <li key={c.label}><span>{c.ok ? '✅' : '❌'} {c.label}</span>{!c.ok && c.hint && <div className="ml-6 text-amber-300">{c.hint}</div>}</li>)}
        {checks.length === 0 && <li>Verificando…</li>}
      </ul>
      <button className="btn-ghost mt-4" onClick={() => { setChecks([]); run() }}>Testar novamente</button>
    </div>
  )
}
