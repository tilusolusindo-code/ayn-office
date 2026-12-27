// Test-only host for GisGeometryViewer, served to Chromium by tests/e2e/gis-geometry-browser.spec.ts.
// The production app does not use <StrictMode>; this host exists so StrictMode behaviour can be proven in a real browser.
// It is never imported by application code and ships in no bundle.
import {StrictMode} from 'react'
import {flushSync} from 'react-dom'
import {createRoot} from 'react-dom/client'
import GisGeometryViewer from '../../../apps/office/src/gis-geometry-viewer'
import '../../../apps/office/src/styles.css'
import '../../../apps/office/src/gis-polish.css'

type Props={workspace:string;mandate:string}
const root=createRoot(document.getElementById('root') as HTMLElement)
const strict=new URLSearchParams(location.search).get('strict')!=='0'

// flushSync: the commit has happened when this returns, so the test never interacts with a half-updated tree.
function render(props:Props|null) {
  if(!props){flushSync(()=>root.render(null));return}
  const viewer=<main className="office-module desk-page"><GisGeometryViewer {...props}/></main>
  flushSync(()=>root.render(strict?<StrictMode>{viewer}</StrictMode>:viewer))
}
Object.assign(window,{__host:{render,strict}})
