import {expect,it} from 'vitest'
import {demoPlan,demoScenario,workspace} from '../../database/demo/scenario'
import {startAccessHarness} from '../support/access'

it('melatih pemulihan D1 dan fixture tanpa mengambil data asli atau membuat kredensial',async()=>{
  // The isolated demo checkpoint is migration 41; do not make the seed rely on later milestones.
  const source=await startAccessHarness(undefined,41)
  const target=await startAccessHarness(undefined,41)
  const epoch=Math.floor(Date.now()/1000)
  const local=demoScenario(source.database,source.bindings.TASK_ATTACHMENTS)
  const recovered=demoScenario(target.database,target.bindings.TASK_ATTACHMENTS)
  try {
    await target.database.prepare("INSERT INTO workspaces VALUES ('unrelated','Data kontrol sintetis')").run()
    expect(demoPlan()).toMatchObject({credentials:0,fixtureObjects:1})
    expect(await local.status()).toMatchObject({state:'not_seeded'})
    expect(await local.seed(epoch)).toMatchObject({state:'seeded'})
    expect(await local.seed(epoch+20)).toMatchObject({state:'unchanged'})
    const backup=await local.backup()
    expect(backup).toMatchObject({workspace,epoch})
    expect(await target.database.prepare('SELECT count(*) AS n FROM sessions').first()).toEqual({n:0})
    await expect(recovered.restore({...backup,fixture:'berbeda'})).rejects.toThrow('Hanya snapshot sintetis')
    expect(await recovered.status()).toMatchObject({state:'not_seeded'})
    expect(await recovered.restore(backup)).toMatchObject({state:'restored'})
    expect(await recovered.backup()).toEqual(backup)
    expect(await recovered.clean()).toMatchObject({state:'cleaned'})
    expect(await recovered.clean()).toMatchObject({state:'not_seeded'})
    expect((await target.database.prepare('SELECT id FROM workspaces').all()).results).toEqual([{id:'unrelated'}])
    expect((await target.database.prepare('SELECT action FROM demo_operator_audit ORDER BY id').all()).results).toEqual([{action:'restore'},{action:'clean'}])

    const fixture='demo-recovery/'+backup.seedBatchId+'/fixture.txt'
    await source.bindings.TASK_ATTACHMENTS.delete(fixture)
    await expect(local.backup()).rejects.toThrow('objek yang hilang')
    expect(await local.seed(epoch)).toMatchObject({state:'fixture_repaired'})
    expect(await local.backup()).toEqual(backup)
    await source.database.prepare("UPDATE workspaces SET name='Diubah' WHERE id=?").bind(workspace).run()
    await expect(local.seed(epoch)).rejects.toThrow('tidak ditimpa')
    await expect(local.clean()).rejects.toThrow('cleanup ditolak')
    expect(await source.database.prepare('SELECT name FROM workspaces WHERE id=?').bind(workspace).first()).toEqual({name:'Diubah'})
  } finally {
    await source.runtime.dispose()
    await target.runtime.dispose()
  }
},30000)

it('menolak ID yang sudah digunakan dan memulihkan fixture bila FK menggagalkan cleanup',async()=>{
  const h=await startAccessHarness(undefined,41)
  const local=demoScenario(h.database,h.bindings.TASK_ATTACHMENTS)
  try {
    await h.database.prepare("INSERT INTO workspaces VALUES (?,'Workspace lain')").bind(workspace).run()
    const epoch=Math.floor(Date.now()/1000)
    await expect(local.seed(epoch)).rejects.toThrow('ID demo bentrok')
    expect(await h.database.prepare('SELECT name FROM workspaces WHERE id=?').bind(workspace).first()).toEqual({name:'Workspace lain'})
    await h.database.prepare('DELETE FROM workspaces WHERE id=?').bind(workspace).run()
    await local.seed(epoch)
    await h.database.prepare("INSERT INTO access_events VALUES (?,'another-synthetic-event','Jangan dihapus')").bind(workspace).run()
    await expect(local.clean()).rejects.toThrow('cleanup ditolak')
    expect(await h.database.prepare("SELECT id FROM access_events WHERE id='another-synthetic-event'").first()).toEqual({id:'another-synthetic-event'})
  } finally { await h.runtime.dispose() }
},30000)
