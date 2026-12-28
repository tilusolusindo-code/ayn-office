import {describe,expect,it} from 'vitest'
import {gisRegistryResponse} from '../../packages/contracts/src/gis-registry'
import {readFile} from 'node:fs/promises'

const root=new URL('../../',import.meta.url)
const read=(path:string)=>readFile(new URL(path,root),'utf8')

describe('GIS Registry owner read boundary',()=>{
  it('returns bounded dataset and version metadata without evidence or grant enumeration',async()=>{
    const route=await read('apps/api/src/gis/registry-routes.ts')
    expect(route).toContain("actor.role!=='owner'||actor.event_id!==null||actor.division_id!==null")
    expect(route).toContain('const datasetLimit=50')
    expect(route).toContain('const versionLimit=20')
    expect(route).toContain('gis_can_read_dataset_version')
    expect(route).toContain("dec.action<>'archived'")
    expect(route).not.toContain('gis_dataset_version_evidence')
    expect(route).not.toContain('gis_mandate_dataset_scope_events')
    expect(route).not.toContain('evidence_uri')
    expect(route).not.toContain('request_payload')
  })

  it('defaults to deny and requires the development plus explicit release gates',async()=>{
    const route=await read('apps/api/src/gis/registry-routes.ts')
    expect(route).toContain('enabled:(env:WorkerBindings)=>boolean=()=>false')
    expect(route).toContain("c.env.APP_MODE!=='development'||!enabled(c.env)")
    expect(route).toContain('scopePostgres(database(c.env),access.identity.subject,token,mandate.data)')
  })

  it('keeps GIS payload ingestion behind a distinct opt-in gate',async()=>{
    const route=await read('apps/api/src/gis/geometry-routes.ts')
    const mount=await read('apps/api/src/postgres-staging.ts')
    const config=await read('apps/postgres-staging/worker-config.ts')
    expect(route).toContain("ingestEnabled:(env:WorkerBindings)=>boolean=()=>false")
    expect(route).toContain("actor(c,'ingest')")
    expect(mount).toContain("ENABLE_POSTGRES_STAGING_GIS_GEOMETRY_INGEST==='true'")
    expect(config).toContain("AYN_STAGING_GIS_GEOMETRY_INGEST === 'true'")
    expect(config).toContain('gisGeometryIngest&&(!gisGeometry||!v33)')
  })

  it('accepts only the registry response contract and exact workspace identity',()=>{
    const valid=gisRegistryResponse.safeParse({
      workspaceId:'workspace-a',truncated:false,datasets:[{
        datasetId:'8cc1d9bf-4d0e-4db4-a21f-b2bb39959677',
        datasetKind:'administrative_boundary',producerName:'Pemprov DKI',stewardName:'DPMPTSP',
        sourcePortal:'DPMPTSP GIS',sourceItemId:'item-1',jurisdictionCode:'ID-JK',
        title:'Batas kecamatan',sourceUrl:'https://example.test/source',archived:false,
        createdAt:'2026-12-28T00:00:00.000Z',versions:[{
          versionId:'a64c5b54-4e75-44a7-a66a-a9e3485c4d26',sourceRelease:'metadata snapshot',
          sourcePublishedAt:null,licenseIdentifier:'pending',licenseUrl:'https://example.test/license',
          reuseStatus:'unknown',permittedOperations:[],intendedOperations:['view_service'],
          attributionText:'pending verification',validFrom:'2026-12-28',validUntil:null,
          crs:'EPSG:4326',geometryFormat:'GeoJSON',featureCount:null,latestDecision:null,
          canReadGeometry:false,createdAt:'2026-12-28T00:00:00.000Z'
        }]
      }]
    })
    expect(valid.success).toBe(true)
    expect(gisRegistryResponse.safeParse({
      workspaceId:'workspace-a',truncated:false,datasets:[],scopeEvents:[]
    }).success).toBe(false)
  })

  it('mounts the owner selector only for an unscoped owner mandate',async()=>{
    const panel=await read('apps/office/src/gis-panel.tsx')
    const browser=await read('apps/office/src/gis-registry-browser.tsx')
    expect(panel).toContain("selected&&selected.role==='owner'&&!selected.eventId&&!selected.divisionId")
    expect(panel).toContain('<GisRegistryBrowser')
    expect(browser).toContain('/registry')
    expect(browser).toContain("credentials:'same-origin'")
    expect(browser).toContain("cache:'no-store'")
    expect(browser).toContain('parsed.workspaceId!==workspace')
    expect(browser).toContain('selectedVersion?.canReadGeometry')
    expect(browser).toContain('selectedDataset?.archived')
    expect(browser).toContain('const showManualFallback=Boolean(error||(data&&!hasReadableVersion))')
    expect(browser).toContain('server tetap memeriksa izin')
    expect(browser).toContain('<GisGeometryViewer key={`manual:')
  })

  it('does not load geometry until the selected version reports exact read permission',async()=>{
    const browser=await read('apps/office/src/gis-registry-browser.tsx')
    const viewer=await read('apps/office/src/gis-geometry-viewer.tsx')
    expect(browser).toContain('const canShowGeometry=Boolean(selectedDataset&&!selectedDataset.archived&&selectedVersion?.canReadGeometry)')
    expect(browser).toContain('{canShowGeometry&&selectedDataset&&selectedVersion&&')
    expect(viewer).toContain("initialDatasetId&&initialVersionId?{url:geometryUrl(initialDatasetId,initialVersionId)")
    expect(viewer).toContain('registrySelection')
  })

})
