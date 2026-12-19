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
  window.dispatchEvent(new Event('ayn-theme-change'))
}

export function initializeTheme() {
  applyTheme(themePreference())
  systemTheme.addEventListener('change',()=>{ if (currentTheme==='system') applyTheme('system') })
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
