import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase } from '../lib/supabase'
import type { Profile } from '../lib/types'

interface Ctx { session: Session | null; profile: Profile | null; profileError: string | null; loading: boolean; refreshProfile: () => Promise<void>; signOut: () => Promise<void> }
const AuthCtx = createContext<Ctx>({ session: null, profile: null, profileError: null, loading: true, refreshProfile: async () => {}, signOut: async () => {} })
export const useAuth = () => useContext(AuthCtx)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [loading, setLoading] = useState(true)
  const [profileError, setProfileError] = useState<string | null>(null)

  const loadProfile = async (uid: string | undefined) => {
    setProfileError(null)
    if (!uid) return setProfile(null)
    // o perfil é criado por trigger no cadastro; se não existir (conta antiga / trigger ausente) usa ensure_profile
    for (let i = 0; i < 3; i++) {
      const { data, error } = await supabase.from('profiles').select('*').eq('id', uid).maybeSingle()
      if (error) return setProfileError(error.message)
      if (data) return setProfile(data as Profile)
      await new Promise((r) => setTimeout(r, 400))
    }
    const { data, error } = await supabase.rpc('ensure_profile')
    if (error) return setProfileError(error.message)
    setProfile(data as Profile)
  }

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => { setSession(data.session); loadProfile(data.session?.user.id).finally(() => setLoading(false)) })
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => { setSession(s); loadProfile(s?.user.id) })
    return () => sub.subscription.unsubscribe()
  }, [])

  return (
    <AuthCtx.Provider value={{ session, profile, profileError, loading, refreshProfile: () => loadProfile(session?.user.id), signOut: async () => { await supabase.auth.signOut() } }}>
      {children}
    </AuthCtx.Provider>
  )
}
