// Gera supabase/seed.sql com o mercado de jogadores (reais aproximados + fictícios).
// Uso: node scripts/gen-seed.mjs > supabase/seed.sql
// Os atributos dos jogadores reais são estimativas editáveis; as fotos usam avatares gerados (DiceBear) como placeholder.
function mulberry32(a) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 } }
const rnd = mulberry32(2026)
const pick = (a) => a[Math.floor(rnd() * a.length)]
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(v)))

const NAMES = {
  Brasil: { f: ['Thiago', 'Gabriel', 'Lucas', 'Matheus', 'Rafael', 'Bruno', 'Caio', 'Diego', 'Felipe', 'Igor', 'Leandro', 'Murilo', 'Nathan', 'Otávio', 'Pedro', 'Vitor', 'Wesley', 'Yago', 'Davi', 'Renan'], l: ['Silva', 'Souza', 'Costa', 'Lima', 'Pereira', 'Ribeiro', 'Almeida', 'Barbosa', 'Moreira', 'Cardoso', 'Teixeira', 'Nunes', 'Rocha', 'Moura', 'Campos'] },
  Argentina: { f: ['Matías', 'Nicolás', 'Facundo', 'Julián', 'Lautaro', 'Franco', 'Ezequiel', 'Santiago', 'Maximiliano', 'Agustín'], l: ['Fernández', 'Gómez', 'Sosa', 'Romero', 'Acosta', 'Benítez', 'Molina', 'Paredes', 'Ledesma', 'Ibarra'] },
  Uruguai: { f: ['Martín', 'Federico', 'Rodrigo', 'Maximiliano', 'Gonzalo'], l: ['Pereyra', 'Techera', 'Olivera', 'Cabrera', 'Viera'] },
  Colômbia: { f: ['Juan', 'Santiago', 'Andrés', 'Camilo', 'Sebastián'], l: ['Restrepo', 'Valencia', 'Quintero', 'Mejía', 'Cuesta'] },
  França: { f: ['Louis', 'Hugo', 'Jules', 'Antoine', 'Maxime', 'Théo', 'Romain', 'Kylian'], l: ['Moreau', 'Laurent', 'Dubois', 'Girard', 'Fontaine', 'Mercier', 'Lemaire'] },
  Espanha: { f: ['Álvaro', 'Pablo', 'Sergio', 'Iván', 'Adrián', 'Hugo', 'Marcos', 'Dani'], l: ['Navarro', 'Ortega', 'Castillo', 'Vega', 'Marín', 'Cano', 'Ibáñez'] },
  Portugal: { f: ['Tiago', 'Rúben', 'Diogo', 'João', 'Nuno', 'André'], l: ['Ferreira', 'Carvalho', 'Pinto', 'Mendes', 'Lopes', 'Matos'] },
  Itália: { f: ['Marco', 'Luca', 'Matteo', 'Alessio', 'Davide', 'Federico'], l: ['Rossi', 'Bianchi', 'Conti', 'Greco', 'Marino', 'Ferri'] },
  Alemanha: { f: ['Jonas', 'Lukas', 'Felix', 'Niklas', 'Leon', 'Tim'], l: ['Müller', 'Becker', 'Hartmann', 'Keller', 'Brandt', 'Krüger'] },
  Inglaterra: { f: ['Jack', 'Harry', 'Oliver', 'Callum', 'Jordan', 'Reece'], l: ['Walker', 'Bennett', 'Hughes', 'Fletcher', 'Sutton', 'Barnes'] },
  Holanda: { f: ['Daan', 'Sven', 'Joris', 'Bram', 'Ruben'], l: ['de Vries', 'van Dijk', 'Bakker', 'Visser', 'Smit'] },
  Nigéria: { f: ['Chidi', 'Emeka', 'Tunde', 'Kelechi', 'Ayo'], l: ['Okafor', 'Adeyemi', 'Eze', 'Balogun', 'Nwosu'] },
  Senegal: { f: ['Idrissa', 'Mamadou', 'Cheikh', 'Ousmane'], l: ['Diop', 'Ndiaye', 'Sarr', 'Fall'] },
  Japão: { f: ['Haruto', 'Ren', 'Kaito', 'Sora'], l: ['Tanaka', 'Kobayashi', 'Matsuda', 'Hayashi'] },
  Croácia: { f: ['Luka', 'Ivan', 'Marko', 'Domagoj'], l: ['Kovačić', 'Horvat', 'Babić', 'Perišić'] },
}
const NATS = [...Array(8).fill('Brasil'), ...Array(2).fill('Argentina'), 'Uruguai', 'Colômbia', ...Array(2).fill('França'), ...Array(2).fill('Espanha'), 'Portugal', 'Itália', 'Alemanha', 'Inglaterra', 'Holanda', 'Nigéria', 'Senegal', 'Japão', 'Croácia']

const TPL = { GOL: [-25, -45, -15, -35, 3, -5], ZAG: [-8, -25, -10, -18, 5, 4], LAT: [4, -18, -4, -6, -3, 0], VOL: [-5, -15, 2, -8, 3, 4], MEI: [-2, -6, 5, 3, -12, -4], PON: [8, -3, -1, 7, -25, -8], ATA: [3, 6, -8, 0, -30, -2] }
const COUNT = { GOL: 22, ZAG: 40, LAT: 32, VOL: 28, MEI: 40, PON: 32, ATA: 36 }

function attrs(pos, ovr) {
  const t = TPL[pos]; const a = t.map((d) => clamp(ovr + d + (rnd() - 0.5) * 8, 25, 97))
  return { pace: a[0], shooting: a[1], passing: a[2], dribbling: a[3], defending: a[4], physical: a[5] }
}
const price = (ovr) => Math.max(0.5, Math.round(((ovr - 62) / 4.5) ** 2 * 2) / 2)
const esc = (s) => s.replace(/'/g, "''")
const photo = (n) => `https://api.dicebear.com/9.x/avataaars/svg?seed=${encodeURIComponent(n)}`

// Reais (valores aproximados e editáveis): nome, nacionalidade, idade, posição, overall
const REAL = [
  ['Lionel Messi', 'Argentina', 39, 'ATA', 88], ['Kylian Mbappé', 'França', 27, 'ATA', 91], ['Erling Haaland', 'Noruega', 26, 'ATA', 91], ['Vinícius Júnior', 'Brasil', 26, 'PON', 90],
  ['Neymar', 'Brasil', 34, 'PON', 82], ['Lamine Yamal', 'Espanha', 19, 'PON', 89], ['Raphinha', 'Brasil', 29, 'PON', 87], ['Rodrygo', 'Brasil', 25, 'PON', 83], ['Endrick', 'Brasil', 20, 'ATA', 78],
  ['Mohamed Salah', 'Egito', 34, 'PON', 87], ['Harry Kane', 'Inglaterra', 33, 'ATA', 89], ['Cristiano Ronaldo', 'Portugal', 41, 'ATA', 82],
  ['Rodri', 'Espanha', 30, 'VOL', 90], ['Casemiro', 'Brasil', 34, 'VOL', 80], ['Bruno Guimarães', 'Brasil', 28, 'MEI', 85], ['Jude Bellingham', 'Inglaterra', 23, 'MEI', 89],
  ['Pedri', 'Espanha', 23, 'MEI', 87], ['Kevin De Bruyne', 'Bélgica', 35, 'MEI', 86], ['Luka Modrić', 'Croácia', 40, 'MEI', 80],
  ['Virgil van Dijk', 'Holanda', 35, 'ZAG', 86], ['Marquinhos', 'Brasil', 32, 'ZAG', 85], ['Éder Militão', 'Brasil', 28, 'ZAG', 84], ['Gabriel Magalhães', 'Brasil', 28, 'ZAG', 86],
  ['Alisson', 'Brasil', 33, 'GOL', 89], ['Thibaut Courtois', 'Bélgica', 34, 'GOL', 89], ['Danilo', 'Brasil', 35, 'LAT', 78], ['Wesley', 'Brasil', 23, 'LAT', 78],
]

const rows = []
const used = new Set()
for (const [n, nat, age, pos, ovr] of REAL) { used.add(n); rows.push({ name: n, nat, age, pos, ovr, real: true }) }
for (const pos of Object.keys(COUNT)) {
  for (let i = 0; i < COUNT[pos]; i++) {
    const nat = pick(NATS); const pool = NAMES[nat] ?? NAMES.Brasil
    let name; do { name = `${pick(pool.f)} ${pick(pool.l)}` } while (used.has(name)); used.add(name)
    const r = rnd(); const ovr = clamp(r < 0.06 ? 85 + rnd() * 5 : r < 0.25 ? 78 + rnd() * 7 : r < 0.65 ? 70 + rnd() * 8 : 60 + rnd() * 10, 55, 92)
    rows.push({ name, nat, age: clamp(18 + rnd() * 17, 18, 36), pos, ovr, real: false })
  }
}
const out = ['-- Gerado por scripts/gen-seed.mjs  (jogadores reais: valores aproximados; fictícios: gerados)', 'truncate table players cascade;',
  'insert into players (name, photo_url, nationality, age, position, overall, pace, shooting, passing, dribbling, defending, physical, base_price, is_real) values']
out.push(rows.map((p) => {
  const a = attrs(p.pos, p.ovr)
  return `('${esc(p.name)}','${photo(p.name)}','${esc(p.nat)}',${p.age},'${p.pos}',${p.ovr},${a.pace},${a.shooting},${a.passing},${a.dribbling},${a.defending},${a.physical},${price(p.ovr)},${p.real})`
}).join(',\n') + ';')
console.log(out.join('\n'))
