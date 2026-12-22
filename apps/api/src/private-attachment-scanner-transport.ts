const internalScanUrl = 'https://attachment-admission.internal/v1/scan'
const noncePattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/
const tokenPattern = /^[A-Za-z0-9_-]{43,128}$/

interface PrivateScannerIngress {
  /** Canonical independently approved service-auth hostname, not the Office hostname. */
  origin: string
  accessClientId: string
  accessClientSecret: string
  scannerToken: string
}

/**
 * Prepare the private scanner transport without installing a binding or route.
 * Create only from operator-controlled configuration after approving the host.
 * The Edge admission layer still checks its deadline, nonce, digest and size.
 */
export function privateAttachmentScannerTransport(
  config: PrivateScannerIngress,
  network:typeof fetch=(input,init)=>globalThis.fetch(input,init),
) {
  const origin = config.origin
  const clientId = config.accessClientId
  const clientSecret = config.accessClientSecret
  const scannerToken = config.scannerToken
  if (!/^https:\/\/(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(origin) ||
      origin.trim()!==origin || /\.(?:workers\.dev|pages\.dev|cloudflareaccess\.com)$/.test(origin) ||
      !/^[a-z0-9_-]{8,127}\.access$/.test(clientId) || clientId.trim()!==clientId ||
      !/^[A-Za-z0-9_-]{32,160}$/.test(clientSecret) || clientSecret.trim()!==clientSecret ||
      !tokenPattern.test(scannerToken) || scannerToken.trim()!==scannerToken || clientSecret===scannerToken) {
    throw new Error('Invalid private attachment scanner configuration')
  }
  const endpoint=origin+'/v1/scan'
  return {
    async fetch(request: Request) {
      const nonce=request.headers.get('X-AYN-Scan-Nonce')
      if(request.method!=='POST'||request.url!==internalScanUrl||!request.body||
        request.headers.get('Content-Type')!=='application/octet-stream'||request.headers.has('Content-Encoding')||
        nonce?.length!==36||!noncePattern.test(nonce)||request.signal.aborted) {
        throw new Error('Invalid private attachment scanner request')
      }
      // Do not forward cookies, actor identity, file names, or incoming auth.
      const init = {
        method:'POST', redirect:'error' as const, body:request.body, signal:request.signal, duplex:'half' as const,
        headers:{
          'Content-Type':'application/octet-stream','X-AYN-Scan-Nonce':nonce,
          'CF-Access-Client-Id':clientId,'CF-Access-Client-Secret':clientSecret,
          Authorization:'Bearer '+scannerToken,
        },
      }
      try {
        const response=await network(endpoint,init)
        if(response.redirected||(response.status>=300&&response.status<400)) throw new Error('Redirect')
        return response
      } catch {
        // Do not include provider details, headers or private endpoint in errors.
        throw new Error('Private attachment scanner unavailable')
      }
    },
  }
}
