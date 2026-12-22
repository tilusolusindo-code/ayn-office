// Closed rehearsal taxonomy. Edges describe metadata, never access or official policy.
export const documentConceptParents = {
    'pelaporan-organisasi': null,
    'pertanggungjawaban-keuangan': 'pelaporan-organisasi',
    'rekonsiliasi-kas': 'pertanggungjawaban-keuangan',
    'bukti-transfer': 'pertanggungjawaban-keuangan',
    'pelaporan-pora': 'pelaporan-organisasi',
    'laporan-kegiatan': 'pelaporan-pora',
    'korespondensi': null,
    'surat-masuk': 'korespondensi',
} as const
export type DocumentConcept=keyof typeof documentConceptParents

export function documentConceptDistance(root:DocumentConcept,label:DocumentConcept):number {
  let current:DocumentConcept|null=label
  for(let distance=0;current!==null&&distance<=2;distance+=1){
    if(current===root)return distance
    current=documentConceptParents[current]
  }
  return -1
}
