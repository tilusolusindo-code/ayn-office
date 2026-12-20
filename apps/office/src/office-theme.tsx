import {useEffect,useState} from 'react'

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
let inMemoryTheme:Theme|undefined
function applyTheme(theme:Theme) {
  currentTheme=theme
  document.documentElement.dataset.theme=resolveTheme(theme)
  syncSystemBars()
  window.dispatchEvent(new Event('ayn-theme-change'))
}

const resolveTheme=(theme:Theme)=>theme==='system'?(systemTheme.matches?'dark':'light'):theme

function syncSavedTheme() {
  const preference=inMemoryTheme??themePreference()
  if(preference!==currentTheme||document.documentElement.dataset.theme!==resolveTheme(preference)) applyTheme(preference)
  else syncSystemBars()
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
  window.addEventListener('pageshow',syncSavedTheme)
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)syncSavedTheme()})
  window.addEventListener('storage',event=>{if(event.key===key||event.key===null)syncSavedTheme()})
}

export function OfficeThemePicker() {
  const [theme,setTheme]=useState(themePreference)
  useEffect(()=>{
    const sync=()=>setTheme(currentTheme)
    window.addEventListener('ayn-theme-change',sync)
    return ()=>window.removeEventListener('ayn-theme-change',sync)
  },[])
  function choose(value:Theme) {
    setTheme(value)
    applyTheme(value)
    try {localStorage.setItem(key,value);inMemoryTheme=undefined} catch {inMemoryTheme=value}
  }
  return <fieldset className="theme-options">
    <legend>Tema aplikasi</legend>
    <div>{options.map(([value,label])=><label key={value}>
      <input type="radio" name="theme" value={value} checked={theme===value} onChange={()=>choose(value)} />
      <span>{label}</span>
    </label>)}</div>
  </fieldset>
}
