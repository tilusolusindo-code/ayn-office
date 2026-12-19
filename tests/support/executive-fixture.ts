import {agendaInstant,dateInput,shiftDay} from '../../apps/office/src/agenda-period'
import {startAccessHarness} from './access'

export async function startExecutiveFixture() {
  const harness=await startAccessHarness()
  const db=harness.database
  const today=dateInput(new Date())
  const tomorrow=shiftDay(today,1)
  const start=+agendaInstant(today+'T09:00')
  const program=crypto.randomUUID()

  try {
    await db.batch([
      db.prepare("INSERT INTO workspaces VALUES ('ui-visual','AYN Office · Simulasi'),('ui-empty','AYN Office · Ruang kosong')"),
      db.prepare(`INSERT INTO identities VALUES ('ui-owner','ui-owner@example.invalid',unixepoch()),
        ('ui-pa','ui-pa@example.invalid',unixepoch()),('ui-empty-owner','ui-empty-owner@example.invalid',unixepoch())`),
      db.prepare(`INSERT INTO mandates(id,subject,workspace_id,role,parent_id,starts_at,expires_at) VALUES
        ('ui-owner','ui-owner','ui-visual','owner',NULL,unixepoch()-86400,unixepoch()+2592000),
        ('ui-pa','ui-pa','ui-visual','assistant','ui-owner',unixepoch()-86400,unixepoch()+2592000),
        ('ui-empty-owner','ui-empty-owner','ui-empty','owner',NULL,unixepoch()-86400,unixepoch()+2592000)`),
      ...([
        ['Rapat koordinasi pimpinan','Balai Kegiatan Utara','balai-utara',today+'T09:00',today+'T09:45'],
        ['Tinjauan anggaran PORA','Balai Kegiatan Utara','balai-utara',today+'T10:30',today+'T11:15'],
        ['Peninjauan venue','Taman Kegiatan Selatan','taman-selatan',today+'T14:00',today+'T15:00'],
        ['Pemeriksaan perlengkapan','Arena Olahraga Utara','arena-utara',today+'T23:45',tomorrow+'T00:30'],
        ['Briefing tim pelaksana','Balai Kegiatan Utara','balai-utara',tomorrow+'T08:00',tomorrow+'T08:30'],
      ] as const).map(([title,place,pointId,from,to])=>db.prepare(`INSERT INTO agenda_entries(workspace_id,id,owner_subject,visibility,title,location,
        notes,starts_at,ends_at,status,version,created_at,updated_at,updated_by,synthetic_location_id)
        VALUES ('ui-visual',?,'ui-owner','office',?,?,'Catatan simulasi untuk uji detail agenda.',?,?,'scheduled',1,unixepoch(),unixepoch(),'ui-owner',?)`)
        .bind(crypto.randomUUID(),title,place,+agendaInstant(from),+agendaInstant(to),pointId)),
      ...([
        ['Tinjau konsep jadwal kunjungan',Math.floor(+agendaInstant(today+'T23:55')/1000),'assigned'],
        ['Konfirmasi lokasi rapat koordinasi',Math.floor(Date.now()/1000)-7200,'in_progress'],
        ['Kirim materi briefing ke tim',Math.floor(+agendaInstant(tomorrow+'T10:00')/1000),'assigned'],
        ['Verifikasi daftar peserta kegiatan',Math.floor(Date.now()/1000)-600,'completed'],
        ...Array.from({length:20},(_,index)=>[
          'Tindak lanjut program wilayah '+(index+1),Math.floor(+agendaInstant(shiftDay(today,index+2)+'T10:00')/1000),'assigned',
        ] as const),
      ] as const).map(([title,due,status],index)=>db.prepare(`INSERT INTO team_tasks(id,assignee_mandate_id,created_by_mandate_id,updated_by_mandate_id,
        title,description,due_at,created_at,status) VALUES (?,'ui-pa','ui-owner','ui-owner',?,
        'Pastikan ruang dan jadwal tim tersedia.',?,?,?)`).bind(crypto.randomUUID(),title,due,Math.floor(Date.now()/1000)-10800-index,status)),
      db.prepare(`INSERT INTO approval_requests(id,requester_mandate_id,reviewer_mandate_id,title,description,
        updated_by_mandate_id,created_at,updated_at) VALUES (?,'ui-pa','ui-owner','Penyesuaian jadwal koordinasi',
        'Ajukan perubahan jadwal koordinasi tim ke hari berikutnya.','ui-pa',unixepoch(),unixepoch())`).bind(crypto.randomUUID()),
      db.prepare(`INSERT INTO finance_entries(workspace_id,id,direction,amount_idr,occurred_on,memo,
        submitted_by,updated_by,status,updated_at) VALUES ('ui-visual',?,'income',3750000,date('now'),
        'Penerimaan kegiatan sintetis','ui-pa','ui-owner','approved',unixepoch())`).bind(crypto.randomUUID()),
      db.prepare(`INSERT INTO finance_entries(workspace_id,id,direction,amount_idr,occurred_on,memo,
        submitted_by,updated_by,status,updated_at) VALUES ('ui-visual',?,'expense',850000,?,
        'Logistik rapat sintetis','ui-pa','ui-owner','approved',unixepoch())`).bind(crypto.randomUUID(),today),
      db.prepare(`INSERT INTO secretariat_letters(workspace_id,id,direction,reference,letter_date,counterparty,
        subject,summary,status,assigned_to,instruction,created_by,updated_by,updated_at) VALUES
        ('ui-visual',?,'incoming','SYN/IN/001',?,'Mitra Wilayah Sintetis','Permohonan koordinasi wilayah',
         'Surat uji untuk agenda koordinasi.','assigned','ui-pa','Siapkan bahan rapat.','ui-owner','ui-owner',unixepoch()),
        ('ui-visual',?,'outgoing','SYN/OUT/001',?,'Tim Kegiatan Sintetis','Konfirmasi rapat persiapan',
         'Contoh surat keluar.','registered',NULL,'','ui-owner','ui-owner',unixepoch())`)
        .bind(crypto.randomUUID(),today,crypto.randomUUID(),shiftDay(today,-1)),
      db.prepare(`INSERT INTO pora_programs(workspace_id,id,name,description,created_by_mandate_id,updated_by_mandate_id,created_at,updated_at)
        VALUES ('ui-visual',?,'Program wilayah sintetis','','ui-owner','ui-owner',unixepoch(),unixepoch())`).bind(program),
      db.prepare(`INSERT INTO pora_events(workspace_id,id,program_id,name,description,venue,starts_at_ms,ends_at_ms,
        created_by_mandate_id,updated_by_mandate_id,created_at,updated_at,synthetic_location_id)
        VALUES ('ui-visual',?,?,'Koordinasi wilayah Utara','','Balai Kegiatan Utara',?,?,
        'ui-owner','ui-owner',unixepoch(),unixepoch(),'balai-utara')`).bind(crypto.randomUUID(),program,start,start+3600000),
    ])
    return {...harness, bindings:{...harness.bindings, ENABLE_DEMO:'true', ENABLE_PUSH_SIMULATION:'true'}}
  } catch (error) {await harness.runtime.dispose();throw error}
}
