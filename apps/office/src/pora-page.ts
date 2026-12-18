import { useEffect, useState } from 'react'

export function usePoraPage<T>(endpoint: string, schema: { parse(value: unknown): T }) {
  const [page,setPage] = useState<T>()
  const [loading,setLoading] = useState(true)
  const [error,setError] = useState('')
  const [revision,setRevision] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    void (async () => {
      try {
        const response = await fetch(endpoint,{cache:'no-store',signal:controller.signal})
        if (!response.ok) throw new Error('PORA unavailable')
        const result = schema.parse(await response.json())
        if (!controller.signal.aborted) { setPage(result); setError('') }
      } catch {
        if (!controller.signal.aborted) { setPage(undefined); setError('Data PORA tidak dapat dimuat. Periksa akses mandat.') }
      } finally { if (!controller.signal.aborted) setLoading(false) }
    })()
    return () => controller.abort()
  },[endpoint,schema,revision])
  return { page,loading,error,refresh:() => { setLoading(true); setRevision((value) => value + 1) } }
}
