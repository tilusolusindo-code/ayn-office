import { Component } from 'react'
import type { ReactNode } from 'react'

export class WorkspaceBoundary extends Component<{children:ReactNode;recovery?:ReactNode},{failed:boolean}> {
  state={failed:false}
  static getDerivedStateFromError() {return {failed:true}}
  render() {
    if (!this.state.failed) return this.props.children
    return <section className="access-panel" aria-label="Pemulihan ruang kerja">
      <p role="alert">Bagian ruang kerja tidak dapat dimuat. Sesi tidak diubah.</p>
      <button type="button" onClick={()=>window.location.reload()}>Muat ulang ruang kerja</button>
      {this.props.recovery}
    </section>
  }
}
