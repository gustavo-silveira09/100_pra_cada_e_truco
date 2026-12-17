import { Component, type ReactNode } from 'react'

/** Evita tela em branco: mostra o erro de execução na tela. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null }
  static getDerivedStateFromError(error: Error) { return { error } }
  render() {
    if (!this.state.error) return this.props.children
    return (
      <div style={{ padding: 24, maxWidth: 720, margin: '0 auto', color: '#fff', fontFamily: 'sans-serif' }}>
        <h1 style={{ fontSize: 24, fontWeight: 700 }}>Algo deu errado</h1>
        <p style={{ opacity: 0.8 }}>Copie a mensagem abaixo e envie para quem está ajudando você:</p>
        <pre style={{ whiteSpace: 'pre-wrap', background: '#000', padding: 12, borderRadius: 8, color: '#f87171' }}>{String(this.state.error.stack ?? this.state.error.message)}</pre>
        <button onClick={() => location.reload()} style={{ marginTop: 12, padding: '8px 16px', borderRadius: 8, background: '#22c55e', color: '#000', fontWeight: 700 }}>Recarregar</button>
      </div>
    )
  }
}
