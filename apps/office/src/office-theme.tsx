import {useState} from 'react'

const key='ayn-office-theme'
const options=[['system','Ikuti sistem'],['light','Terang'],['dark','Gelap']] as const
type Theme=typeof options[number][0]

function themePreference():Theme {
  try {
    const saved=localStorage.getItem(key)
    return saved==='light'||saved==='dark'?saved:'system'
  } catch { return 'system' }
}

const systemTheme=window.matchMedia('(prefers-color-scheme: dark)')
let currentTheme:Theme='system'
function applyTheme(theme:Theme) {
  currentTheme=theme
  document.documentElement.dataset.theme=theme==='system'?(systemTheme.matches?'dark':'light'):theme
  syncSystemBars()
  window.dispatchEvent(new Event('ayn-theme-change'))
}

function syncSystemBars() {
  const mode=document.documentElement.dataset.theme==='dark'?'dark':'light'
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content',mode==='dark'?'#191b1f':'#ffffff')
  document.querySelector('meta[name="color-scheme"]')?.setAttribute('content',mode)
}
export function initializeTheme() {
  applyTheme(themePreference())
  systemTheme.addEventListener('change',()=>{ if (currentTheme==='system') applyTheme('system') })
  // Chrome's installed window can keep its previous chrome color when resumed.
  window.addEventListener('pageshow',syncSystemBars)
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)syncSystemBars()})
}

export function OfficeThemePicker() {
  const [theme,setTheme]=useState(themePreference)
  function choose(value:Theme) {
    setTheme(value)
    applyTheme(value)
    try { localStorage.setItem(key,value) } catch { /* The current page still reflects the selected theme. */ }
  }
  return <fieldset className="theme-options">
    <legend>Tema aplikasi</legend>
    <div>{options.map(([value,label])=><label key={value}>
      <input type="radio" name="theme" value={value} checked={theme===value} onChange={()=>choose(value)} />
      <span>{label}</span>
    </label>)}</div>
  </fieldset>
}
