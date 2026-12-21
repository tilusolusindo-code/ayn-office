import {createRoot} from 'react-dom/client'
import './styles.css'
// The application shell bundles these eagerly (office-summary, finance/secretariat panels); mirror that here.
import './desk-system.css'
import './desk-registers.css'
import './premium-files.css'
import {ArchiveAttachments} from './archive-attachments'

/**
 * Test-only entry for the loopback rehearsal Vite process (vite.archive-gateway.config.ts). It mounts the real
 * component with the real design system; it is not referenced by the Worker build or the application shell.
 */
const params=new URLSearchParams(window.location.search)
const version=Number(params.get('version')??'3')
const endpoint=params.get('kind')==='report'
  ? '/api/v1/pora/fixture-owner/events/22222222-2222-4222-8222-222222222222/report'
  : '/api/v1/secretariat/fixture-owner/documents/11111111-1111-4111-8111-111111111111'

createRoot(document.getElementById('root')!).render(
  <main className="desk-theme" style={{padding:16,maxWidth:720}}>
    <ArchiveAttachments endpoint={endpoint} version={version} />
  </main>,
)
