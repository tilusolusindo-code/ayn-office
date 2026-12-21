import {archiveAttachmentPage} from '@ayn/contracts'
import type {ArchiveAttachmentPage} from '@ayn/contracts'
// The gateway contract is not re-exported from the package index (owned by the backend track); import it directly.
import {passiveArchivePage,passiveArchiveUploadResponse} from '../../../packages/contracts/src/passive-archive-gateway'
import type {PassiveArchiveReason} from '../../../packages/contracts/src/passive-archive-gateway'

/** Mirrors PASSIVE_TEXT_MAX_BYTES in the server policy; the server stays authoritative. */
export const gatewayTextMaxBytes=64*1024
const gatewayNamePattern=/^[a-z0-9][a-z0-9 _-]{0,94}\.txt$/i
const gatewayMimePattern=/^text\/plain(?:;[ \t]*charset=utf-8)?$/i

export type GatewayPage=ReturnType<typeof passiveArchivePage.parse>
export type GatewayEntry=GatewayPage['entries'][number]
export type GatewayStatus=GatewayEntry['status']
export type AttachmentPage=
  | {mode:'gateway';page:GatewayPage}
  | {mode:'legacy';page:ArchiveAttachmentPage}

/**
 * The opted-in local candidate replaces the legacy archive routes with the passive gateway; the default Worker
 * still serves the legacy shape. Both are strict about their own shape, so detection never guesses.
 */
export const attachmentPageSchema={
  parse(value:unknown):AttachmentPage {
    const gateway=passiveArchivePage.safeParse(value)
    if (gateway.success) return {mode:'gateway',page:gateway.data}
    return {mode:'legacy',page:archiveAttachmentPage.parse(value)}
  },
}

export const gatewayStatusLabel:Record<GatewayStatus,string>={
  quarantined:'Karantina',
  sealed:'Tersegel',
  blocked:'Ditolak',
  failed:'Gagal',
}

export const gatewayStatusHint:Record<GatewayStatus,string>={
  quarantined:'Menunggu pemeriksaan. Belum dapat dipratinjau atau diunduh.',
  sealed:'Lolos pemeriksaan pasif. Pratinjau dan unduh tersedia.',
  blocked:'Tidak lolos pemeriksaan. Tidak ada jalur untuk melewatinya.',
  failed:'Pemeriksaan tidak selesai. Isi file tidak dirilis.',
}

export const gatewayReasonLabel:Record<PassiveArchiveReason,string>={
  invalid_name:'Nama file tidak memenuhi aturan.',
  invalid_mime:'Jenis file harus teks biasa (text/plain).',
  invalid_size:'Ukuran file di luar batas 64 KiB.',
  invalid_utf8:'Isi file bukan teks UTF-8 yang valid.',
  unsafe_text:'Isi mengandung karakter kontrol, markup, perintah, atau tautan.',
  storage:'Penyimpanan privat tidak dapat memproses file.',
  integrity:'Pemeriksaan integritas gagal.',
}

/** Only sealed copies may be previewed or downloaded; every other status is read-only metadata. */
export function canOpenGatewayFile(status:GatewayStatus) {
  return status==='sealed'
}

export function gatewayReason(reason:PassiveArchiveReason|null) {
  return reason?gatewayReasonLabel[reason]:''
}

/** Client-side mirror of the server policy so obviously invalid files never create a quarantine record. */
export function validateGatewayUpload(file:{name:string;size:number;type:string}):string|null {
  if (!file.size) return 'File kosong tidak dapat diunggah.'
  if (file.size>gatewayTextMaxBytes) return 'Ukuran file melebihi 64 KiB.'
  if (!gatewayNamePattern.test(file.name)) return 'Nama harus huruf/angka (boleh spasi, _ atau -), tanpa karakter lain, dan berakhiran .txt.'
  if (!gatewayMimePattern.test(file.type)) return 'Pilih file teks biasa (.txt, text/plain).'
  return null
}

export function gatewayUploadFailure(status:number):string {
  switch (status) {
    case 400: case 413: case 415: return 'Hanya TXT UTF-8 sampai 64 KiB yang diterima.'
    case 401: return 'Sesi berakhir. Masuk kembali untuk melanjutkan.'
    case 403: return 'Permintaan ditolak. Muat ulang halaman lalu coba lagi.'
    case 404: return 'Versi atau cakupan tidak ditemukan. Perbarui lampiran.'
    case 409: return 'Konflik: ID unggahan atau versi telah berubah. Perbarui lampiran, lalu pilih file lagi.'
    case 429: return 'Batas percobaan unggah untuk versi ini tercapai. Tidak ada file yang dirilis.'
    default: return 'Pemrosesan belum berhasil. Tidak ada file yang dirilis. Perbarui status lampiran.'
  }
}

export function gatewayReadFailure(status:number,action:'preview'|'download'):string {
  const noun=action==='preview'?'Pratinjau':'Unduhan'
  switch (status) {
    case 401: return 'Sesi berakhir. Masuk kembali untuk melanjutkan.'
    case 404: return noun+' tidak tersedia: akses, versi, atau status lampiran telah berubah. Perbarui lampiran.'
    case 503: return noun+' ditahan: pemeriksaan integritas atau audit belum berhasil. Tidak ada isi yang dirilis.'
    default: return noun+' gagal. Periksa akses lalu coba lagi.'
  }
}

/** Reads a blocked (422) upload response; anything unexpected degrades to a generic refusal. */
export function blockedUploadMessage(body:unknown):string {
  const parsed=passiveArchiveUploadResponse.safeParse(body)
  const reason=parsed.success?gatewayReason(parsed.data.reason):''
  return 'Lampiran ditolak oleh pemeriksaan.'+(reason?' '+reason:'')
}
