import { test } from 'node:test'
import assert from 'node:assert/strict'
import { simulateMatch, slotRoles, mulberry32, type Player, type TeamInput } from '../supabase/functions/_shared/sim.ts'

let uid = 0
function mkPlayer(role: Player['position'], base: number, rnd: () => number): Player {
  const j = () => Math.round(base + (rnd() - 0.5) * 10)
  return { id: 'p' + uid++, name: 'Jogador ' + uid, nationality: ['BRA', 'ARG', 'FRA'][Math.floor(rnd() * 3)], age: 25, position: role, overall: j(), pace: j(), shooting: role === 'ATA' ? j() + 5 : j() - 10, passing: j(), dribbling: j(), defending: role === 'ZAG' || role === 'GOL' ? j() + 5 : j() - 15, physical: j() }
}
function mkTeam(name: string, base: number, formation = '4-3-3', seed = 1): TeamInput {
  const rnd = mulberry32(seed + base)
  const starters = slotRoles(formation).map((r) => mkPlayer(r, base, rnd))
  const bench = (['GOL', 'ZAG', 'MEI', 'ATA', 'PON'] as const).map((r) => mkPlayer(r, base - 5, rnd))
  return { userId: name, name, formation, strategy: 'equilibrada', starters, bench }
}

test('média de gols realista e jogo equilibrado', () => {
  let goals = 0, home = 0, away = 0, draws = 0; const N = 1500
  for (let i = 0; i < N; i++) {
    const r = simulateMatch(mkTeam('A', 75, '4-3-3', i), mkTeam('B', 75, '4-4-2', i + 99999), i + 1)
    goals += r.score[0] + r.score[1]
    if (r.score[0] > r.score[1]) home++; else if (r.score[0] < r.score[1]) away++; else draws++
  }
  const avg = goals / N
  console.log('gols/jogo', avg.toFixed(2), 'V/E/D', home, draws, away)
  assert.ok(avg > 1.8 && avg < 4, `média de gols fora do esperado: ${avg}`)
})

test('time mais forte vence mais, mas azar existe', () => {
  let strong = 0, weak = 0, d = 0; const N = 800
  for (let i = 0; i < N; i++) {
    const r = simulateMatch(mkTeam('Forte', 84, '4-3-3', i), mkTeam('Fraco', 70, '4-3-3', i + 5000), i + 7)
    if (r.score[0] > r.score[1]) strong++; else if (r.score[0] < r.score[1]) weak++; else d++
  }
  console.log('forte', strong, 'empates', d, 'fraco', weak)
  assert.ok(strong > weak * 3 && weak > 0)
})

test('mata-mata nunca termina sem vencedor; eventos e narração presentes', () => {
  for (let i = 0; i < 300; i++) {
    const r = simulateMatch(mkTeam('A', 75, '4-3-3', i), mkTeam('B', 75, '4-3-3', i + 1), i, { knockout: true })
    assert.ok(r.winner === 0 || r.winner === 1)
    assert.ok(r.events.length > 3 && r.events[0].type === 'kickoff')
    const goals = r.events.filter((e) => e.type === 'goal').length
    assert.equal(goals, r.score[0] + r.score[1])
  }
})

test('determinístico por seed', () => {
  const a = simulateMatch(mkTeam('A', 75), mkTeam('B', 75, '4-4-2'), 42)
  const b = simulateMatch(mkTeam('A', 75), mkTeam('B', 75, '4-4-2'), 42)
  assert.deepEqual(a.score, b.score); assert.equal(a.events.length, b.events.length)
})
