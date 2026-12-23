import { gzipSync, gunzipSync } from 'fflate'

const utf8 = new TextEncoder()
const owned = (bytes: Uint8Array) => Uint8Array.from(bytes).buffer
export function b64(bytes: Uint8Array): string {
  let out = ''
  for (let i = 0; i < bytes.length; i += 0x6000) {
    out += btoa(String.fromCharCode(...bytes.subarray(i, i + 0x6000)))
  }
  return out
}
export const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
export const newKey = (extractable = true) =>
  crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, extractable, ['encrypt', 'decrypt'])
export const importKey = (s: string) => {
  const raw = unb64(s)
  if (raw.length !== 32) throw Error('恢复密钥长度不正确')
  return crypto.subtle.importKey('raw', owned(raw), 'AES-GCM', true, ['encrypt', 'decrypt'])
}
export const exportKey = async (key: CryptoKey) =>
  b64(new Uint8Array(await crypto.subtle.exportKey('raw', key)))

// Authenticate the purpose and workspace epoch as well as the encrypted bytes.
export async function seal(key: CryptoKey, aad: string, bytes: Uint8Array) {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const source = bytes.length > 512 ? gzipSync(bytes, { level: 3 }) : bytes
  const data = new Uint8Array(source.length + 1)
  data[0] = source === bytes ? 0 : 1
  data.set(source, 1)
  const enc = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: utf8.encode(aad) },
    key,
    data,
  )
  return b64(iv) + b64(new Uint8Array(enc))
}

export async function open(key: CryptoKey, aad: string, text: string) {
  const data = new Uint8Array(
    await crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: owned(unb64(text.slice(0, 16))),
        additionalData: utf8.encode(aad),
      },
      key,
      owned(unb64(text.slice(16))),
    ),
  )
  if (data[0] === 0) return data.subarray(1)
  const gzip = data.subarray(1)
  const size = new DataView(gzip.buffer, gzip.byteOffset, gzip.byteLength).getUint32(
    gzip.length - 4,
    true,
  )
  if (size > 128 * 1024 * 1024) throw Error('单次更新过大')
  return gunzipSync(gzip, { out: new Uint8Array(size) })
}

const rsa = { name: 'RSA-OAEP', hash: 'SHA-256' }
const pair = (extractable: boolean) =>
  crypto.subtle.generateKey(
    { ...rsa, modulusLength: 3072, publicExponent: new Uint8Array([1, 0, 1]) },
    extractable,
    ['wrapKey', 'unwrapKey'],
  )
export async function newDevice() {
  const keys = await pair(false)
  const pub = b64(new Uint8Array(await crypto.subtle.exportKey('spki', keys.publicKey)))
  return { pub, secret: keys.privateKey, id: await fingerprint(pub) }
}
// A creator can put an envelope in the backup using only this public key.
// Only owner devices and the offline recovery code can unlock the vault private key.
export async function newVault(root: CryptoKey, epoch: string) {
  const keys = await pair(true)
  const pub = b64(new Uint8Array(await crypto.subtle.exportKey('spki', keys.publicKey)))
  const locked = await seal(
    root,
    'vault:' + epoch,
    new Uint8Array(await crypto.subtle.exportKey('pkcs8', keys.privateKey)),
  )
  return { pub, locked }
}
export async function unlockVault(root: CryptoKey, epoch: string, locked: string) {
  return crypto.subtle.importKey(
    'pkcs8',
    owned(await open(root, 'vault:' + epoch, locked)),
    rsa,
    false,
    ['unwrapKey'],
  )
}
export async function fingerprint(pub: string) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', utf8.encode(pub)))
  return Array.from(digest, (x) => x.toString(16).padStart(2, '0')).join('')
}
export async function wrap(key: CryptoKey, pub: string, expected?: string) {
  if (expected !== undefined && (await fingerprint(pub)) !== expected) throw Error('设备公钥与指纹不符')
  const pk = await crypto.subtle.importKey('spki', owned(unb64(pub)), rsa, false, ['wrapKey'])
  return b64(new Uint8Array(await crypto.subtle.wrapKey('raw', key, pk, 'RSA-OAEP')))
}
export async function unwrap(packet: string, secret: CryptoKey) {
  return crypto.subtle.unwrapKey('raw', owned(unb64(packet)), secret, 'RSA-OAEP', 'AES-GCM', true, [
    'encrypt',
    'decrypt',
  ])
}
