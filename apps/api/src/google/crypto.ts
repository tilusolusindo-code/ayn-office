import { base64url } from 'jose'

const encoder = new TextEncoder()
const decoder = new TextDecoder()
const bytes = (encoded: string) => new Uint8Array(base64url.decode(encoded))

export async function googleTokenVault(encoded: string) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(encoded)) throw new Error('Invalid Google token key')
  const raw = bytes(encoded)
  if (raw.length !== 32) throw new Error('Invalid Google token key')
  const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt'])
  return {
    async seal(value: string, binding: readonly string[]) {
      const iv = crypto.getRandomValues(new Uint8Array(12))
      const ciphertext = await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv, additionalData: encoder.encode(JSON.stringify(binding)) }, key, encoder.encode(value),
      )
      return `v1.${base64url.encode(iv)}.${base64url.encode(new Uint8Array(ciphertext))}`
    },
    async open(value: string, binding: readonly string[]) {
      const [version, iv, ciphertext, extra] = value.split('.')
      if (version !== 'v1' || !iv || !ciphertext || extra !== undefined) throw new Error('Invalid sealed token')
      const plaintext = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: bytes(iv), additionalData: encoder.encode(JSON.stringify(binding)) }, key, bytes(ciphertext),
      )
      return decoder.decode(plaintext)
    },
  }
}

export async function pkceChallenge(verifier: string) {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(verifier))
  return base64url.encode(new Uint8Array(digest))
}
