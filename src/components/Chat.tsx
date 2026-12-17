import { useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import type { Message, RoomPlayer } from '../lib/types'
import { Avatar, useToast } from './Ui'

export function Chat({ roomId, userId, messages, players }: { roomId: string; userId: string; messages: Message[]; players: RoomPlayer[] }) {
  const [text, setText] = useState('')
  const end = useRef<HTMLDivElement>(null)
  const toast = useToast()
  useEffect(() => { end.current?.scrollIntoView({ behavior: 'smooth' }) }, [messages.length])
  const send = async (e: React.FormEvent) => {
    e.preventDefault()
    const body = text.trim(); if (!body) return
    setText('')
    const { error } = await supabase.from('room_messages').insert({ room_id: roomId, user_id: userId, body })
    if (error) toast(error.message, 'err')
  }
  const by = (id: string) => players.find((p) => p.user_id === id)?.profiles
  return (
    <div className="card flex h-full min-h-[260px] flex-col p-3">
      <div className="label mb-2">Chat da sala</div>
      <div className="flex-1 space-y-2 overflow-y-auto pr-1">
        {messages.length === 0 && <p className="text-sm text-slate-500">Nenhuma mensagem ainda. Diga oi! 👋</p>}
        {messages.map((m) => {
          const p = by(m.user_id); const mine = m.user_id === userId
          return (
            <div key={m.id} className={`flex items-end gap-2 ${mine ? 'flex-row-reverse' : ''}`}>
              <Avatar url={p?.avatar_url} name={p?.username ?? '?'} size={24} />
              <div className={`max-w-[80%] rounded-2xl px-3 py-1.5 text-sm ${mine ? 'bg-brand-500 text-pitch-950' : 'bg-pitch-600'}`}>
                {!mine && <div className="text-[10px] font-bold text-brand-400">{p?.username}</div>}{m.body}
              </div>
            </div>
          )
        })}
        <div ref={end} />
      </div>
      <form onSubmit={send} className="mt-2 flex gap-2">
        <input className="input" value={text} onChange={(e) => setText(e.target.value)} placeholder="Mensagem…" maxLength={300} />
        <button className="btn-primary px-4">➤</button>
      </form>
    </div>
  )
}
