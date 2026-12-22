import {z} from 'zod'
import {documentConceptParents,type DocumentConcept} from './document-concept-taxonomy'
import {documentCategory,documentConfidentiality,documentDetail,letterId} from './secretariat'

const version=documentDetail.shape.version

// Native metadata proposal: no query text, body projection or implicit access.
export const documentConceptTerms=Object.keys(documentConceptParents) as [DocumentConcept,...DocumentConcept[]]
const documentConceptTerm=z.enum(documentConceptTerms)
const documentConceptModule = z.enum(['secretariat','finance','pora'])
const documentConceptDivision = z.enum(['secretariat','finance','pora'])
const documentConceptFilters = {
  module:documentConceptModule.optional(),
  division:documentConceptDivision.optional(),
  documentType:documentCategory.optional(),
  classification:documentConfidentiality.optional(),
  concept:documentConceptTerm.optional(),
}
export const nativeDocumentConceptQuery = z.strictObject({...documentConceptFilters,after:letterId.optional(),includeNarrower:z.literal('yes').optional()})
  .refine(({module,division,documentType,classification,concept})=>
    module!==undefined||division!==undefined||documentType!==undefined||classification!==undefined||concept!==undefined)
  .refine(({includeNarrower,concept})=>includeNarrower===undefined||concept!==undefined)
export const nativeDocumentConceptPage = z.strictObject({
  taxonomyVersion:z.literal('governed-taxonomy-v1'),
  coverage:z.enum(['partial','reviewed']),
  unreviewedCount:z.int().min(0).max(200),
  entries:z.array(z.strictObject({
    id:letterId,version,documentType:documentCategory,classification:documentConfidentiality,
    module:documentConceptModule,division:documentConceptDivision,
    match:z.strictObject({label:documentConceptTerm,relation:z.enum(['exact','narrower'])}).optional(),
  })).max(20),
  next:letterId.nullable(),
})
