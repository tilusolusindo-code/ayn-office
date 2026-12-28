import {gisRegistryResponse} from '../../../packages/contracts/src/gis-registry'
import type {GisRegistryResponse} from '../../../packages/contracts/src/gis-registry'
import GisGeometryViewer from './gis-geometry-viewer'
import {useEffect,useMemo,useState} from 'react'

type Dataset=GisRegistryResponse['datasets'][number]
type Version=Dataset['versions'][number]

const decisionLabels:Record<NonNullable<Version['latestDecision']>,string>={
  submitted:'Menunggu keputusan',
  returned:'Perlu perbaikan',
  approved_for_uat:'Disetujui untuk UAT',
  rejected:'Ditolak',
}
function responseError(status:number) {
  if(status===401)return 'Sesi berakhir. Masuk kembali untuk membuka Registry.'
  if(status===403)return 'Daftar Registry hanya tersedia untuk mandat owner workspace.'
  if(status===404)return 'Registry tidak tersedia untuk workspace atau mandat aktif.'
  return 'Registry belum dapat dimuat. Coba lagi.'
}

export default function GisRegistryBrowser({workspace,mandate}:{workspace:string;mandate:string}) {
  const [data,setData]=useState<GisRegistryResponse>()
  const [loading,setLoading]=useState(true)
  const [error,setError]=useState('')
  const [refreshCount,setRefreshCount]=useState(0)
  const [datasetId,setDatasetId]=useState('')
  const [versionId,setVersionId]=useState('')

  useEffect(()=>{
    const controller=new AbortController()
    let active=true
    setLoading(true);setError('');setData(undefined)
    void (async()=>{
      try {
        const url=`/api/v1/workspaces/${encodeURIComponent(workspace)}/gis/${encodeURIComponent(mandate)}/registry`
        const response=await fetch(url,{method:'GET',credentials:'same-origin',cache:'no-store',
          signal:controller.signal,headers:{Accept:'application/json'}})
        if(!response.ok)throw Object.assign(new Error(responseError(response.status)),{status:response.status})
        const parsed=gisRegistryResponse.parse(await response.json())
        if(parsed.workspaceId!==workspace)throw new Error('Registry merespons workspace yang berbeda.')
        if(active){
          setData(parsed)
          const first=parsed.datasets.find(item=>!item.archived&&item.versions.length>0)??parsed.datasets[0]
          setDatasetId(first?.datasetId??'')
          const firstVersion=first?.versions.find(item=>item.canReadGeometry)??first?.versions[0]
          setVersionId(firstVersion?.versionId??'')
        }
      } catch(reason) {
        if(active&&!controller.signal.aborted){
          const status=reason&&typeof reason==='object'&&'status' in reason&&typeof reason.status==='number'?reason.status:undefined
          setError(status?responseError(status):reason instanceof Error?reason.message:'Respons Registry tidak valid.')
        }
      } finally {if(active)setLoading(false)}
    })()
    return ()=>{active=false;controller.abort()}
  },[workspace,mandate,refreshCount])

  const selectedDataset=useMemo(()=>data?.datasets.find(item=>item.datasetId===datasetId),[data,datasetId])
  const selectedVersion=useMemo(()=>selectedDataset?.versions.find(item=>item.versionId===versionId),[selectedDataset,versionId])
  const canShowGeometry=Boolean(selectedDataset&&!selectedDataset.archived&&selectedVersion?.canReadGeometry)
  const hasReadableVersion=Boolean(data?.datasets.some(item=>!item.archived&&item.versions.some(version=>version.canReadGeometry)))
  const showManualFallback=Boolean(error||(data&&!hasReadableVersion))
  const decision=selectedVersion?.latestDecision
  const statusText=selectedDataset?.archived?'Diarsipkan':decision
    ?decisionLabels[decision]:'Belum ada keputusan versi'

  return <section className="gis-geometry-viewer" aria-labelledby="gis-registry-title">
    <header className="gis-geometry-heading"><div>
      <p className="desk-label">GIS Registry V3</p>
      <h3 id="gis-registry-title">Dataset terdaftar</h3>
      <p>Pilih dataset dan versi. Akses geometri diperiksa kembali untuk mandat yang sedang dipilih.</p>
    </div></header>
    {loading&&<p className="gis-geometry-state" role="status">Memuat daftar dataset Registry…</p>}
    {error&&<div className="gis-geometry-state is-error" role="alert"><p>{error}</p>
      <button type="button" onClick={()=>setRefreshCount(n=>n+1)}>Coba lagi</button></div>}
    {data&&<>
      {data.truncated&&<p className="gis-map-status" role="status">Daftar dibatasi untuk menjaga kinerja. Dataset tambahan belum ditampilkan.</p>}
      {!data.datasets.length
        ? <p className="gis-geometry-state">Belum ada dataset terdaftar. Data sumber belum masuk ke Registry.</p>
        : <div className="gis-geometry-form">
            <label>Dataset
              <select value={datasetId} onChange={event=>{
                const next=data.datasets.find(item=>item.datasetId===event.target.value)
                setDatasetId(next?.datasetId??'')
                setVersionId((next?.versions.find(item=>item.canReadGeometry)??next?.versions[0])?.versionId??'')
              }}>
                {data.datasets.map(item=><option key={item.datasetId} value={item.datasetId}>
                  {item.title}{item.archived?' · Arsip':''}
                </option>)}
              </select>
            </label>
            {selectedDataset?.versions.length
              ? <label>Versi
                  <select value={versionId} onChange={event=>setVersionId(event.target.value)}>
                    {selectedDataset.versions.map(item=><option key={item.versionId} value={item.versionId}>
                      {item.sourceRelease} · {item.latestDecision?decisionLabels[item.latestDecision]:'Belum diputuskan'}
                      {item.canReadGeometry?' · Dapat dibaca':''}
                    </option>)}
                  </select>
                </label>
              : <p className="gis-geometry-state">Dataset ini belum memiliki versi.</p>}
          </div>}
      {selectedDataset&&<div className="gis-geometry-meta">
        <strong>{selectedDataset.title}</strong>
        <span>{selectedDataset.producerName} · {selectedDataset.stewardName}</span>
        <span>{selectedDataset.sourcePortal} · {selectedDataset.sourceItemId}</span>
        <span>{statusText} · {selectedDataset.archived?'Arsip':selectedVersion?.reuseStatus??'Tanpa versi'}</span>
        {selectedVersion&&<span>{selectedVersion.crs} · {selectedVersion.geometryFormat} · {selectedVersion.featureCount===null?'Jumlah fitur belum dicatat':selectedVersion.featureCount.toLocaleString('id-ID')+' fitur'}</span>}
      </div>}
      {selectedDataset&&!selectedDataset.archived&&selectedVersion&&!selectedVersion.canReadGeometry&&
        <p className="gis-geometry-state">Geometri belum dapat dibaca. Versi harus lolos persetujuan UAT, memiliki izin penggunaan yang sesuai, dan grant aktif untuk dataset serta versi yang persis sama.</p>}
      {selectedDataset?.archived&&<p className="gis-geometry-state">Dataset ini diarsipkan dan tidak dapat dibuka sebagai layer aktif.</p>}
      {canShowGeometry&&selectedDataset&&selectedVersion&&
        <GisGeometryViewer key={selectedDataset.datasetId+':'+selectedVersion.versionId}
          workspace={workspace} mandate={mandate} initialDatasetId={selectedDataset.datasetId}
          initialVersionId={selectedVersion.versionId} registrySelection/>}
    </>}
    {showManualFallback&&<div className="gis-geometry-manual-fallback">
      <p className="gis-geometry-state">Registry kosong atau belum memiliki versi yang dapat dibaca. Lookup manual tersedia sebagai fallback; server tetap memeriksa izin untuk dataset dan versi yang persis sama.</p>
      <GisGeometryViewer key={`manual:${workspace}:${mandate}`} workspace={workspace} mandate={mandate}/>
    </div>}
  </section>
}
