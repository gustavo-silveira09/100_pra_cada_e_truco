export const money = (v: number | null | undefined) => `R$ ${(Number(v ?? 0)).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} mi`
export const POS_LABEL: Record<string, string> = { GOL: 'Goleiro', ZAG: 'Zagueiro', LAT: 'Lateral', VOL: 'Volante', MEI: 'Meio-campista', PON: 'Ponta', ATA: 'Atacante' }
export const POS_COLOR: Record<string, string> = { GOL: '#f59e0b', ZAG: '#38bdf8', LAT: '#60a5fa', VOL: '#a78bfa', MEI: '#34d399', PON: '#fb923c', ATA: '#f87171' }
export const FLAG: Record<string, string> = { Brasil: '🇧🇷', Argentina: '🇦🇷', Uruguai: '🇺🇾', Colômbia: '🇨🇴', França: '🇫🇷', Espanha: '🇪🇸', Portugal: '🇵🇹', Itália: '🇮🇹', Alemanha: '🇩🇪', Inglaterra: '🏴󠁧󠁢󠁥󠁮󠁧󠁿', Holanda: '🇳🇱', Nigéria: '🇳🇬', Senegal: '🇸🇳', Japão: '🇯🇵', Croácia: '🇭🇷', Noruega: '🇳🇴', Egito: '🇪🇬', Bélgica: '🇧🇪' }
export const ovrColor = (o: number) => (o >= 85 ? 'from-amber-300 to-yellow-500 text-amber-950' : o >= 78 ? 'from-emerald-300 to-green-500 text-green-950' : o >= 70 ? 'from-slate-200 to-slate-400 text-slate-900' : 'from-orange-300 to-orange-600 text-orange-950')
export const initials = (n: string) => n.split(' ').map((x) => x[0]).slice(0, 2).join('').toUpperCase()
