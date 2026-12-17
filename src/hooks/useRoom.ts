import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase, rpc } from '../lib/supabase'
import type { Bid, Lineup, Lot, Match, Message, Room, RoomPlayer, Scorer, SquadRow, Standing, Tx } from '../lib/types'
import type { PublicState, Card } from '../../supabase/functions/_shared/truco'

export interface RoomData {
  room: Room | null; players: RoomPlayer[]; lots: Lot[]; bids: Bid[]; squad: SquadRow[]; txs: Tx[]
  lineups: Lineup[]; matches: Match[]; messages: Message[]; standings: Standing[]; scorers: Scorer[]
  truco: { id: string; public_state: PublicState } | null; hand: Card[]; loaded: boolean
}
const empty: RoomData = { room: null, players: [], lots: [], bids: [], squad: [], txs: [], lineups: [], matches: [], messages: [], standings: [], scorers: [], truco: null, hand: [], loaded: false }

/** Carrega a sala e mantém tudo sincronizado via Supabase Realtime (postgres_changes + presence). Reconecta sozinho. */
export function useRoom(roomId: string, userId: string) {
  const [data, setData] = useState<RoomData>(empty)
  const [online, setOnline] = useState<Set<string>>(new Set())
  const [conn, setConn] = useState<'connecting' | 'online' | 'offline'>('connecting')
  const [missing, setMissing] = useState(false)
  const timers = useRef<Record<string, ReturnType<typeof setTimeout>>>({})

  const fetchers: Record<string, () => Promise<Partial<RoomData>>> = {
    rooms: async () => {
      const { data: room } = await supabase.from('rooms').select('*').eq('id', roomId).maybeSingle()
      if (!room) setMissing(true)
      return { room: room as Room | null }
    },
    room_players: async () => {
      const { data: rows } = await supabase.from('room_players').select('*, profiles(*)').eq('room_id', roomId).order('seat')
      return { players: (rows ?? []) as RoomPlayer[] }
    },
    auction_lots: async () => {
      const { data: rows } = await supabase.from('auction_lots').select('*, players(*)').eq('room_id', roomId).order('order_idx')
      return { lots: (rows ?? []) as Lot[] }
    },
    bids: async () => {
      const { data: rows } = await supabase.from('bids').select('*').eq('room_id', roomId).order('id', { ascending: false }).limit(40)
      return { bids: (rows ?? []) as Bid[] }
    },
    squad: async () => {
      const { data: rows } = await supabase.from('squad').select('*, players(*)').eq('room_id', roomId)
      return { squad: (rows ?? []) as SquadRow[] }
    },
    transactions: async () => {
      const { data: rows } = await supabase.from('transactions').select('*').eq('room_id', roomId).order('id', { ascending: false })
      return { txs: (rows ?? []) as Tx[] }
    },
    lineups: async () => {
      const { data: rows } = await supabase.from('lineups').select('*').eq('room_id', roomId)
      return { lineups: (rows ?? []) as Lineup[] }
    },
    matches: async () => {
      const { data: rows } = await supabase.from('matches').select('*').eq('room_id', roomId).order('round').order('starts_at')
      const [{ data: st }, { data: sc }] = await Promise.all([
        supabase.from('standings').select('*').eq('room_id', roomId),
        supabase.from('top_scorers').select('*').eq('room_id', roomId).order('goals', { ascending: false }).limit(15),
      ])
      const standings = ((st ?? []) as Standing[]).sort((a, b) => b.points - a.points || b.goal_diff - a.goal_diff || b.goals_for - a.goals_for)
      return { matches: (rows ?? []) as Match[], standings, scorers: (sc ?? []) as Scorer[] }
    },
    room_messages: async () => {
      const { data: rows } = await supabase.from('room_messages').select('*').eq('room_id', roomId).order('id', { ascending: false }).limit(100)
      return { messages: ((rows ?? []) as Message[]).reverse() }
    },
    truco_games: async () => {
      const { data: g } = await supabase.from('truco_games').select('id, public_state').eq('room_id', roomId).maybeSingle()
      return { truco: (g as RoomData['truco']) ?? null }
    },
    truco_hands: async () => {
      const { data: g } = await supabase.from('truco_games').select('id').eq('room_id', roomId).maybeSingle()
      if (!g) return { hand: [] }
      const { data: h } = await supabase.from('truco_hands').select('cards').eq('game_id', g.id).maybeSingle()
      return { hand: ((h?.cards ?? []) as Card[]) }
    },
  }

  const refetch = useCallback((table: string, delay = 60) => {
    clearTimeout(timers.current[table])
    timers.current[table] = setTimeout(async () => {
      const part = await fetchers[table]?.()
      if (part) setData((d) => ({ ...d, ...part }))
    }, delay)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId])

  const refetchAll = useCallback(async () => {
    const parts = await Promise.all(Object.values(fetchers).map((f) => f()))
    setData((d) => Object.assign({}, d, ...parts, { loaded: true }))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId])

  useEffect(() => {
    setData(empty); setMissing(false)
    refetchAll()
    const ch = supabase.channel(`room:${roomId}`, { config: { presence: { key: userId } } })
    const tables: [string, string][] = [
      ['rooms', `id=eq.${roomId}`], ['room_players', `room_id=eq.${roomId}`], ['room_messages', `room_id=eq.${roomId}`], ['auction_lots', `room_id=eq.${roomId}`],
      ['bids', `room_id=eq.${roomId}`], ['squad', `room_id=eq.${roomId}`], ['transactions', `room_id=eq.${roomId}`], ['lineups', `room_id=eq.${roomId}`],
      ['matches', `room_id=eq.${roomId}`], ['truco_games', `room_id=eq.${roomId}`],
    ]
    for (const [table, filter] of tables) ch.on('postgres_changes', { event: '*', schema: 'public', table, filter }, () => { refetch(table, table === 'room_messages' ? 0 : 40); if (table === 'truco_games') refetch('truco_hands', 40) })
    ch.on('postgres_changes', { event: '*', schema: 'public', table: 'truco_hands' }, () => refetch('truco_hands', 40))
    ch.on('presence', { event: 'sync' }, () => setOnline(new Set(Object.keys(ch.presenceState()))))
    ch.subscribe(async (status) => {
      if (status === 'SUBSCRIBED') { setConn((prev) => { if (prev === 'offline') refetchAll(); return 'online' }); await ch.track({ at: Date.now() }) }
      else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') setConn('offline')
    })
    // batimento: marca presença no banco e re-sincroniza ao voltar para a aba (reconexão)
    rpc('heartbeat', { p_room: roomId }).catch(() => {})
    const hb = setInterval(() => rpc('heartbeat', { p_room: roomId }).catch(() => {}), 10_000)
    const vis = () => { if (document.visibilityState === 'visible') { refetchAll(); rpc('heartbeat', { p_room: roomId }).catch(() => {}) } }
    document.addEventListener('visibilitychange', vis); window.addEventListener('online', vis)
    return () => { clearInterval(hb); document.removeEventListener('visibilitychange', vis); window.removeEventListener('online', vis); Object.values(timers.current).forEach((t) => clearTimeout(t)); supabase.removeChannel(ch) }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId, userId])

  return { ...data, online, conn, missing, refetchAll }
}
