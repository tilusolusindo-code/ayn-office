import {expect,it} from 'vitest'
import {agendaMapMarkers} from '../../apps/office/src/agenda-map-locations'

it('uses explicit catalogue selections, not free text, and excludes cancelled agenda',()=>{
  const seed = {title:'Agenda sintetis',status:'scheduled' as const}
  const entries = [
    {...seed,id:'explicit',location:'Ruang rapat',locationId:'balai-utara' as const},
    {...seed,id:'cleared',location:'Balai Kegiatan Utara',locationId:null},
    {...seed,id:'legacy',location:'Balai Kegiatan Utara'},
    {...seed,id:'cancelled',status:'cancelled' as const,locationId:'balai-utara' as const},
  ]
  expect(agendaMapMarkers(entries)).toEqual([{id:'explicit',name:seed.title,locationId:'balai-utara'}])
})
