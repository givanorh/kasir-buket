// v1.13: galat render React tidak lagi menjadi layar putih: tampil pesan + tombol muat ulang, dan galat dilaporkan ke log server.
import { Component, type ReactNode } from 'react';
import { reportError } from '../lib/errlog';

export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error, info: { componentStack?: string | null }) {
    const e = new Error(error.message);
    e.name = error.name;
    e.stack = `${error.stack || ''}\nKomponen:${(info.componentStack || '').split('\n').slice(0, 6).join('\n')}`;
    reportError(e, 'Render');
  }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="page" style={{ maxWidth: 520, margin: '15vh auto', textAlign: 'center' }} data-testid="galat-aplikasi">
        <h2>Terjadi galat pada aplikasi</h2>
        <p className="muted">Galat sudah dicatat di log server. Data yang belum terkirim tetap tersimpan di perangkat ini.</p>
        <p className="muted small" style={{ wordBreak: 'break-word' }}>{this.state.error.message}</p>
        <div className="btns" style={{ justifyContent: 'center' }}>
          <button className="btn ghost" onClick={() => this.setState({ error: null })}>Coba lagi</button>
          <button className="btn primary" onClick={() => location.reload()}>Muat ulang</button>
        </div>
      </div>
    );
  }
}
