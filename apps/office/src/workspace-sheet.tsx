import {OfficeIcon} from './office-icon'
import {useEffect,useId,useRef,useState} from 'react'
import type {ReactNode} from 'react'

const wide='(min-width: 1060px)'

export function useWorkspaceWide() {
  const [matches,setMatches]=useState(()=>matchMedia(wide).matches)
  useEffect(()=>{
    const media=matchMedia(wide)
    const sync=()=>setMatches(media.matches)
    media.addEventListener('change',sync)
    return ()=>media.removeEventListener('change',sync)
  },[])
  return matches
}

export function WorkspaceDetail({title,context,description,onClose,children,inline=false}:{
  title:string;context?:string;description?:string;onClose:()=>void;children:ReactNode;inline?:boolean
}) {
  const label=useId()
  const descriptionId=useId()
  const dialog=useRef<HTMLDialogElement>(null)
  const heading=useRef<HTMLHeadingElement>(null)
  useEffect(()=>{
    const element=dialog.current
    const previous=document.activeElement
    if(element&&!element.open) element.showModal()
    heading.current?.focus({preventScroll:true})
    return ()=>{
      element?.close()
      if (previous instanceof HTMLElement&&previous.isConnected) previous.focus({preventScroll:true})
    }
  },[inline])

  const body=<>
    <header className="detail-heading">
      <div>{context&&<p>{context}</p>}<h3 id={label} ref={heading} tabIndex={-1}>{title}</h3></div>
      <button className="slice-icon-action" type="button" aria-label="Tutup panel" onClick={onClose}><OfficeIcon name="close"/></button>
    </header>
    <div className="detail-body">{description&&<p id={descriptionId} className="native-sheet-description">{description}</p>}{children}</div>
  </>
  return inline
    ? <aside className="workspace-detail" aria-labelledby={label} aria-describedby={description?descriptionId:undefined}>{body}</aside>
    : <dialog ref={dialog} className="workspace-detail workspace-sheet" aria-labelledby={label} aria-describedby={description?descriptionId:undefined}
        onCancel={event=>{event.preventDefault();onClose()}}>{body}</dialog>
}
