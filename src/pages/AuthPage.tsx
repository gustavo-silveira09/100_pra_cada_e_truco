import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAction } from '../components/Ui'

export function AuthPage({ next }: { next: string }) {
  const [mode, setMode] = useState<'login' | 'signup'>('login')
  const [email, setEmail] = useState(''); const [password, setPassword] = useState(''); const [name, setName] = useState('')
  const [info, setInfo] = useState('')
  const { run, busy } = useAction()

  const submit = (e: React.FormEvent) => {
    e.preventDefault(); setInfo('')
    run(async () => {
      if (mode === 'signup') {
        const { data, error } = await supabase.auth.signUp({ email, password, options: { data: { name } } })
        if (error) throw error
        if (!data.session) setInfo('Cadastro feito! Confirme o e-mail que enviamos para entrar.')
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password })
        if (error) throw new Error(error.message === 'Invalid login credentials' ? 'E-mail ou senha incorretos' : error.message)
      }
    })
  }
  const google = () => run(async () => { const { error } = await supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin + next } }); if (error) throw error })
  const reset = () => run(async () => { if (!email) throw new Error('Digite seu e-mail primeiro'); const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: location.origin }); if (error) throw error; setInfo('Enviamos um link para redefinir a senha.') })

  return (
    <div className="grid min-h-screen place-items-center p-4">
      <div className="w-full max-w-md">
        <div className="mb-6 text-center"><div className="text-6xl">⚽🃏</div><h1 className="font-display text-5xl font-extrabold"><span className="text-brand-400">100</span> PRA CADA</h1><p className="text-slate-400">Leilão de craques + Truco Paulista online com os amigos</p></div>
        <form onSubmit={submit} className="card space-y-3">
          {mode === 'signup' && <input className="input" placeholder="Nome de jogador" value={name} onChange={(e) => setName(e.target.value)} required minLength={3} maxLength={24} />}
          <input className="input" type="email" placeholder="E-mail" value={email} onChange={(e) => setEmail(e.target.value)} required />
          <input className="input" type="password" placeholder="Senha (mín. 6 caracteres)" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={6} />
          <button className="btn-primary w-full" disabled={busy}>{mode === 'login' ? 'Entrar' : 'Criar conta'}</button>
          <button type="button" className="btn-ghost w-full" onClick={google} disabled={busy}><svg width="18" height="18" viewBox="0 0 48 48"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9 3.5l6.7-6.7C35.6 2.4 30.2 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.8 6.1C12.3 13.5 17.7 9.5 24 9.5z" /><path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.2 5.3-4.6 6.9l7.5 5.8c4.4-4.1 6.8-10.1 6.8-17.2z" /><path fill="#FBBC05" d="M10.4 28.7c-.5-1.4-.8-2.9-.8-4.7s.3-3.2.8-4.7l-7.8-6.1C.9 16.3 0 20 0 24s.9 7.7 2.6 10.8l7.8-6.1z" /><path fill="#34A853" d="M24 48c6.2 0 11.4-2 15.2-5.5l-7.5-5.8c-2.1 1.4-4.7 2.3-7.7 2.3-6.3 0-11.7-4-13.6-9.8l-7.8 6.1C6.5 42.6 14.6 48 24 48z" /></svg> Continuar com Google</button>
          {info && <p className="rounded-lg bg-brand-500/15 p-2 text-sm text-brand-400">{info}</p>}
          <div className="flex justify-between text-sm text-slate-400">
            <button type="button" className="hover:text-white" onClick={() => setMode(mode === 'login' ? 'signup' : 'login')}>{mode === 'login' ? 'Criar uma conta' : 'Já tenho conta'}</button>
            {mode === 'login' && <button type="button" className="hover:text-white" onClick={reset}>Esqueci a senha</button>}
          </div>
        </form>
      </div>
    </div>
  )
}
