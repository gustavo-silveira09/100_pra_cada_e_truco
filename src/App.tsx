import { Link, Navigate, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom'
import { useEffect } from 'react'
import { useAuth } from './hooks/useAuth'
import { useServerClock } from './hooks/useServerClock'
import { configured, rpc } from './lib/supabase'
import { Avatar, Spinner, useAction } from './components/Ui'
import { SetupCheck } from './components/SetupCheck'
import { AuthPage } from './pages/AuthPage'
import { HomePage } from './pages/HomePage'
import { ProfilePage } from './pages/ProfilePage'
import { RoomPage } from './pages/RoomPage'
import type { Room } from './lib/types'

function Shell({ children }: { children: React.ReactNode }) {
  const { profile, signOut } = useAuth()
  return (
    <div className="mx-auto min-h-screen max-w-7xl px-3 pb-10 sm:px-5">
      <header className="sticky top-0 z-40 -mx-3 mb-4 flex items-center justify-between border-b border-white/5 bg-pitch-900/85 px-3 py-3 backdrop-blur sm:-mx-5 sm:px-5">
        <Link to="/" className="font-display text-2xl font-extrabold tracking-wide"><span className="text-brand-400">100</span> PRA CADA <span className="text-xs font-semibold text-slate-400">+ TRUCO</span></Link>
        <div className="flex items-center gap-3">
          <Link to="/perfil" className="flex items-center gap-2 rounded-full bg-white/5 py-1 pl-1 pr-3 hover:bg-white/10"><Avatar size={28} url={profile?.avatar_url} name={profile?.username ?? '?'} /><span className="hidden text-sm font-semibold sm:inline">{profile?.username}</span></Link>
          <button className="text-sm text-slate-400 hover:text-white" onClick={signOut}>Sair</button>
        </div>
      </header>
      {children}
    </div>
  )
}

/** /entrar/CODIGO — entra na sala pelo link de convite. */
function JoinByLink() {
  const { code } = useParams(); const nav = useNavigate(); const { run } = useAction()
  useEffect(() => { run(async () => { const r = await rpc<Room>('join_room', { p_code: code }); nav(`/sala/${r.id}`, { replace: true }) }).then(() => {}) }, [code])
  return <div className="py-20"><Spinner /></div>
}

export function App() {
  const { session, profile, profileError, loading } = useAuth()
  const loc = useLocation()
  useServerClock()
  if (!configured) return <div className="grid min-h-screen place-items-center p-4"><SetupCheck title="Configure o Supabase" extra={<p className="mt-2 text-sm text-slate-300">Faltam as variáveis de ambiente. Copie <code>.env.example</code> para <code>.env.local</code>, preencha e <b>reinicie</b> o servidor.</p>} /></div>
  if (loading) return <div className="grid min-h-screen place-items-center"><Spinner /></div>
  if (!session) return <AuthPage next={loc.pathname} />
  if (!profile) return profileError
    ? <div className="grid min-h-screen place-items-center p-4"><SetupCheck title="Não foi possível carregar seu perfil" extra={<p className="mt-2 text-sm text-red-300">{profileError}</p>} /></div>
    : <div className="grid min-h-screen place-items-center"><Spinner /></div>
  return (
    <Shell>
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/perfil" element={<ProfilePage />} />
        <Route path="/sala/:id" element={<RoomPage />} />
        <Route path="/entrar/:code" element={<JoinByLink />} />
        <Route path="*" element={<Navigate to="/" />} />
      </Routes>
    </Shell>
  )
}
