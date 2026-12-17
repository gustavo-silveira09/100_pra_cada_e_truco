import type { Role, Strategy } from '../../supabase/functions/_shared/sim'
export type { Role, Strategy }

export interface Profile {
  id: string; username: string; avatar_url: string | null
  wins: number; draws: number; losses: number; goals_for: number; goals_against: number; titles: number
  truco_wins: number; truco_losses: number
}
export interface Room {
  id: string; code: string; name: string; game: 'cem_pra_cada' | 'truco'; is_public: boolean; host_id: string
  max_players: number; status: 'lobby' | 'auction' | 'lineup' | 'matches' | 'playing' | 'finished'
  settings: { budget: number; timer: number; increment: number; max_squad: number; mode: 'league' | 'knockout'; lots?: number }
}
export interface RoomPlayer { room_id: string; user_id: string; seat: number; balance: number; spent: number; last_seen: string; profiles?: Profile }
export interface Player {
  id: string; name: string; photo_url: string | null; nationality: string; age: number; position: Role; overall: number
  pace: number; shooting: number; passing: number; dribbling: number; defending: number; physical: number; base_price: number; is_real: boolean
}
export interface Lot {
  id: string; room_id: string; order_idx: number; player_id: string; status: 'queued' | 'active' | 'sold' | 'unsold'
  base_price: number; current_bid: number | null; current_bidder: string | null; ends_at: string | null
  winner: string | null; sold_price: number | null; players?: Player
}
export interface Bid { id: number; lot_id: string; user_id: string; amount: number; created_at: string }
export interface SquadRow { room_id: string; user_id: string; player_id: string; price: number; players?: Player }
export interface Tx { id: number; user_id: string; amount: number; description: string; created_at: string }
export interface Lineup {
  room_id: string; user_id: string; formation: string; slots: (string | null)[]; bench: string[]
  captain: string | null; fk_taker: string | null; pk_taker: string | null; strategy: Strategy; ready: boolean
}
export interface MatchEvent { m: number; type: string; team: 0 | 1 | null; player?: string; assist?: string; text: string; score: [number, number] }
export interface Match {
  id: string; room_id: string; stage: string; round: number; home: string; away: string; score_home: number; score_away: number
  penalties: [number, number] | null; winner: string | null; events: MatchEvent[]
  stats: { possession: [number, number]; shots: [number, number]; onTarget: [number, number]; fouls: [number, number]; yellow: [number, number]; red: [number, number]; corners: [number, number]; ratings: [number, number] }
  players: Record<string, { name: string; team: 0 | 1; goals: number; assists: number; shots: number; yellow: number; red: number; fouls: number; saves: number; rating: number }>
  starts_at: string
}
export interface Message { id: number; user_id: string; body: string; created_at: string }
export interface Standing { user_id: string; username: string; played: number; wins: number; draws: number; losses: number; goals_for: number; goals_against: number; goal_diff: number; points: number }
export interface Scorer { player_id: string; name: string; user_id: string; goals: number; assists: number }
