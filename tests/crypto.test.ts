import { test, expect } from 'vitest'
import { newDevice, wrap, unwrap, seal, open, exportKey, newKey } from '../src/core/crypto'
test('authenticated payloads, devices and epoch separation', async () => {
  const key = await newKey(),
    a = await newDevice(),
    b = await newDevice()
  await expect(wrap(key, a.pub, b.id)).rejects.toThrow('指纹')
  const packet = await wrap(key, a.pub, a.id)
  const imported = await unwrap(packet, a.secret)
  expect(await exportKey(imported)).toBe(await exportKey(key))
  await expect(unwrap(packet, b.secret)).rejects.toThrow()
  const plain = new TextEncoder().encode('密文测试'.repeat(1024))
  const enc = await seal(imported, 'w:42', plain)
  expect(await open(key, 'w:42', enc)).toEqual(plain)
  expect(await seal(key, 'w:42', plain)).not.toBe(enc)
  await expect(open(key, 'w:43', enc)).rejects.toThrow()
  await expect(open(key, 'w:42', enc.slice(0, -4) + 'AAAA')).rejects.toThrow()
}, 30000)
