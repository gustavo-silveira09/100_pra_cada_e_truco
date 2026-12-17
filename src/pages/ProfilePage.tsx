import { useCallback, useEffect, useState } from 'react'
import { rpc, supabase } from '../lib/supabase'
import type { Profile } from '../lib/types'
import { Avatar, useAction, useToast } from '../components/Ui'
import { useAuth } from '../hooks/useAuth'
import { money } from '../lib/format'

interface Friendship { id: string; requester: string; addressee: string; status: 'pending' | 'accepted' }

export function ProfilePage() {
  const { profile: p0, refreshProfile } = useAuth(); const profile = p0!; const { run, busy } = useAction(); const toast = useToast()
  const [username, setUsername] = useState(profile.username)
  const [friends, setFriends] = useState<Friendship[]>([]); const [profiles, setProfiles] = useState<Map<string, Profile>>(new Map())
  const [add, setAdd] = useState(''); const [balance, setBalance] = useState<number | null>(null)

  const load = useCallback(async () => {
    const { data } = await supabase.from('friendships').select('*')
    const rows = (data ?? []) as Friendship[]; setFriends(rows)
    const ids = [...new Set(rows.flatMap((r) => [r.requester, r.addressee]))].filter((i) => i !== profile.id)
    if (ids.length) { const { data: ps } = await supabase.from('profiles').select('*').in('id', ids); setProfiles(new Map((ps ?? []).map((p) => [p.id, p as Profile]))) }
    const { data: rp } = await supabase.from('room_players').select('balance, rooms(status, game)').eq('user_id', profile.id).order('joined_at', { ascending: false })
    const active = (rp ?? []).find((r: any) => r.rooms?.game === 'cem_pra_cada' && r.rooms?.status !== 'finished')
    setBalance(active ? Number((active as any).balance) : null)
  }, [profile.id])
  useEffect(() => {
    load()
    const ch = supabase.channel('friends').on('postgres_changes', { event: '*', schema: 'public', table: 'friendships' }, load).subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [load])

  const upload = (f: File | undefined) => f && run(async () => {
    if (f.size > 2_000_000) throw new Error('Imagem muito grande (máx. 2 MB)')
    const path = `${profile.id}/avatar-${Date.now()}.${f.name.split('.').pop()}`
    const { error } = await supabase.storage.from('avatars').upload(path, f, { upsert: true }); if (error) throw error
    const { data } = supabase.storage.from('avatars').getPublicUrl(path)
    const { error: e2 } = await supabase.from('profiles').update({ avatar_url: data.publicUrl }).eq('id', profile.id); if (e2) throw e2
    await refreshProfile()
  }, 'Foto atualizada!')
  const saveName = () => run(async () => { const { error } = await supabase.from('profiles').update({ username: username.trim() }).eq('id', profile.id); if (error) throw new Error(error.code === '23505' ? 'Esse nome já está em uso' : error.message); await refreshProfile() }, 'Nome atualizado!')
  const other = (f: Friendship) => profiles.get(f.requester === profile.id ? f.addressee : f.requester)
  const accepted = friends.filter((f) => f.status === 'accepted'); const incoming = friends.filter((f) => f.status === 'pending' && f.addressee === profile.id); const outgoing = friends.filter((f) => f.status === 'pending' && f.requester === profile.id)
  const games = profile.wins + profile.draws + profile.losses

  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <div className="card space-y-4">
        <div className="flex items-center gap-4">
          <label className="group relative cursor-pointer"><Avatar size={88} url={profile.avatar_url} name={profile.username} /><span className="absolute inset-0 grid place-items-center rounded-full bg-black/60 text-xs font-semibold opacity-0 transition group-hover:opacity-100">Trocar foto</span><input type="file" accept="image/*" className="hidden" onChange={(e) => upload(e.target.files?.[0])} /></label>
          <div className="flex-1 space-y-2"><input className="input" value={username} onChange={(e) => setUsername(e.target.value)} minLength={3} maxLength={24} /><button className="btn-ghost w-full text-sm" onClick={saveName} disabled={busy || username === profile.username}>Salvar nome</button></div>
        </div>
        <div className="rounded-xl bg-pitch-950/60 p-3 text-center"><div className="label">Saldo na sala atual</div><div className="font-display text-3xl font-extrabold text-brand-400">{balance === null ? 'Sem leilão ativo' : money(balance)}</div></div>
        <div className="grid grid-cols-3 gap-2 text-center">
          {[['Vitórias', profile.wins], ['Empates', profile.draws], ['Derrotas', profile.losses], ['Gols pró', profile.goals_for], ['Gols contra', profile.goals_against], ['Títulos', profile.titles], ['Aproveit.', games ? Math.round(((profile.wins * 3 + profile.draws) / (games * 3)) * 100) + '%' : '—'], ['Truco V', profile.truco_wins], ['Truco D', profile.truco_losses]].map(([k, v]) => <div key={k as string} className="rounded-xl bg-pitch-700/60 p-2"><div className="font-display text-2xl font-extrabold">{v}</div><div className="text-[11px] text-slate-400">{k}</div></div>)}
        </div>
      </div>

      <div className="card space-y-4">
        <div className="label">Amigos</div>
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); run(async () => { await rpc('send_friend_request', { p_username: add }); setAdd(''); await load() }, 'Solicitação enviada!') }}>
          <input className="input" placeholder="Nome de usuário do amigo" value={add} onChange={(e) => setAdd(e.target.value)} /><button className="btn-primary" disabled={busy}>Adicionar</button>
        </form>
        {incoming.length > 0 && <div><div className="label mb-1">Solicitações recebidas</div>{incoming.map((f) => <Row key={f.id} p={other(f)}><button className="btn-primary !px-3 !py-1 text-sm" onClick={() => run(async () => { const { error } = await supabase.from('friendships').update({ status: 'accepted' }).eq('id', f.id); if (error) throw error; await load() })}>Aceitar</button><button className="btn-ghost !px-3 !py-1 text-sm" onClick={async () => { await supabase.from('friendships').delete().eq('id', f.id); load() }}>Recusar</button></Row>)}</div>}
        <div><div className="label mb-1">Meus amigos ({accepted.length})</div>
          {accepted.map((f) => <Row key={f.id} p={other(f)}><button className="text-xs text-red-400" onClick={async () => { if (confirm('Desfazer amizade?')) { await supabase.from('friendships').delete().eq('id', f.id); load() } }}>Remover</button></Row>)}
          {accepted.length === 0 && <p className="text-sm text-slate-500">Adicione amigos pelo nome de usuário e convide para suas salas com o código.</p>}</div>
        {outgoing.length > 0 && <div><div className="label mb-1">Pendentes</div>{outgoing.map((f) => <Row key={f.id} p={other(f)}><span className="text-xs text-slate-400">aguardando</span><button className="text-xs text-red-400" onClick={async () => { await supabase.from('friendships').delete().eq('id', f.id); load() }}>Cancelar</button></Row>)}</div>}
        <button className="text-xs text-slate-500" onClick={() => toast('Seu ID: ' + profile.id)}>ver meu ID</button>
      </div>
    </div>
  )
}
const Row = ({ p, children }: { p?: Profile; children: React.ReactNode }) => (
  <div className="flex items-center gap-2 rounded-xl bg-pitch-700/50 p-2 mb-1.5"><Avatar size={30} url={p?.avatar_url} name={p?.username ?? '?'} /><div className="flex-1 truncate font-semibold">{p?.username ?? '…'}</div>{children}</div>
)
