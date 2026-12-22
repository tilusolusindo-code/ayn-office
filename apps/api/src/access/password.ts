import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto'

export const passwordLength = { min: 12, max: 128 } as const
const N = 16384, r = 8, p = 5, size = 32

function derive(password: string, salt: Buffer) {
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(password.normalize('NFC'), salt, size, { N, r, p, maxmem: 64 * 1024 * 1024 },
      (error, key) => error ? reject(error) : resolve(key))
  })
}

export async function hashPassword(password: string) {
  if (password.length < passwordLength.min || password.length > passwordLength.max) {
    throw new RangeError('Password length is out of range')
  }
  const salt = randomBytes(16)
  return ['scrypt', N, r, p, salt.toString('hex'), (await derive(password, salt)).toString('hex')].join('$')
}

export async function verifyPassword(password: string, stored: string) {
  const [scheme, n, blockSize, parallel, salt, hash] = stored.split('$')
  if (scheme !== 'scrypt' || Number(n) !== N || Number(blockSize) !== r || Number(parallel) !== p) return false
  if (password.length > passwordLength.max || !salt || !hash || hash.length !== size * 2) return false
  const expected = Buffer.from(hash, 'hex')
  const actual = await derive(password, Buffer.from(salt, 'hex'))
  return expected.length === actual.length && timingSafeEqual(expected, actual)
}
