import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resolveHand, strength, manilhaFor, newGame, applyAction, dealHand, teamOf, RuleError, type FullState, type Card } from '../supabase/functions/_shared/truco.ts'

test('manilha é a carta seguinte à vira', () => {
  assert.equal(manilhaFor({ r: '7', s: 'H' }), 'Q')
  assert.equal(manilhaFor({ r: '3', s: 'D' }), '4')
  assert.equal(manilhaFor({ r: 'K', s: 'S' }), 'A')
})

test('zap (paus) é a maior carta; manilha vence o 3', () => {
  const m = 'Q'
  const zap: Card = { r: 'Q', s: 'C' }, copas: Card = { r: 'Q', s: 'H' }, ouros: Card = { r: 'Q', s: 'D' }
  assert.ok(strength(zap, m) > strength(copas, m))
  assert.ok(strength(copas, m) > strength(ouros, m))
  assert.ok(strength(ouros, m) > strength({ r: '3', s: 'C' }, m))
  assert.ok(strength({ r: '3', s: 'C' }, m) > strength({ r: '2', s: 'C' }, m))
})

test('regras de empate das vazas', () => {
  assert.equal(resolveHand([0, 0]), 0)
  assert.equal(resolveHand([0, 'T']), 0)
  assert.equal(resolveHand(['T', 1]), 1)
  assert.equal(resolveHand([0, 1]), null)
  assert.equal(resolveHand([0, 1, 'T']), 0)
  assert.equal(resolveHand([0, 1, 1]), 1)
  assert.equal(resolveHand(['T', 'T', 0]), 0)
  assert.equal(resolveHand(['T', 'T', 'T']), 'T')
})

test('truco, aceite, contra-aumento até doze e fuga', () => {
  let s = newGame(2)
  const first = s.turn
  s = applyAction(s, { type: 'truco', seat: first })
  assert.equal(s.phase, 'betting')
  assert.throws(() => applyAction(s, { type: 'accept', seat: first }), RuleError)
  s = applyAction(s, { type: 'truco', seat: 1 - first }) // seis
  assert.equal(s.pending!.to, 6)
  s = applyAction(s, { type: 'truco', seat: first }) // nove
  s = applyAction(s, { type: 'truco', seat: 1 - first }) // doze
  assert.equal(s.pending!.to, 12)
  assert.throws(() => applyAction(s, { type: 'truco', seat: first }), RuleError)
  const s2 = applyAction(s, { type: 'refuse', seat: first })
  assert.equal(s2.scores[1 - first], 9)
  const s3 = applyAction(s, { type: 'accept', seat: first })
  assert.equal(s3.handValue, 12)
  assert.equal(s3.phase, 'playing')
})

test('mão de onze e mão de ferro', () => {
  let s: FullState = newGame(2); s.scores = [11, 5]
  s = dealHand(s)
  assert.equal(s.phase, 'eleven'); assert.equal(s.handValue, 3)
  const run = applyAction(s, { type: 'eleven', seat: 0, play: false })
  assert.equal(run.scores[1], 6)
  s.scores = [11, 11]
  const iron = dealHand(s)
  assert.ok(iron.iron); assert.equal(iron.phase, 'playing')
  assert.throws(() => applyAction(iron, { type: 'truco', seat: iron.turn }), RuleError)
})

test('simulação aleatória: partidas sempre terminam sem erros (2 e 4 jogadores)', () => {
  for (const n of [2, 4] as const) {
    for (let g = 0; g < 300; g++) {
      let s = newGame(n)
      let guard = 0
      while (s.phase !== 'finished' && guard++ < 5000) {
        if (s.phase === 'hand_over') { s = dealHand(s); continue }
        if (s.phase === 'eleven') { s = applyAction(s, { type: 'eleven', seat: s.elevenTeam!, play: Math.random() < 0.7 }); continue }
        if (s.phase === 'betting') {
          const resp = [0, 1, 2, 3].filter((x) => x < n && teamOf(x) !== teamOf(s.pending!.by))[0]
          const r = Math.random()
          try { s = applyAction(s, { type: r < 0.6 ? 'accept' : r < 0.8 ? 'refuse' : 'truco', seat: resp } as any) }
          catch (e) { if (!(e instanceof RuleError)) throw e; s = applyAction(s, { type: 'accept', seat: resp }) }
          continue
        }
        if (Math.random() < 0.08) { try { s = applyAction(s, { type: 'truco', seat: s.turn }); continue } catch { /* regra impediu */ } }
        s = applyAction(s, { type: 'play', seat: s.turn, index: Math.floor(Math.random() * s.hands[s.turn].length) })
      }
      assert.equal(s.phase, 'finished'); assert.ok(s.scores[s.winner!] === 12)
    }
  }
})
