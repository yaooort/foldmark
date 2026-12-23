// @vitest-environment jsdom
import 'fake-indexeddb/auto'
import { webcrypto } from 'node:crypto'
import { test, expect, vi, afterEach } from 'vitest'
import { Workspace } from '../src/core/sync'
import { startupSession } from '../src/core/cloud'
import { records } from '../src/core/storage'
import { newKey } from '../src/core/crypto'
import { Book, seed } from '../src/core/book'
import { seal, open } from '../src/core/crypto'
import * as Y from 'yjs'

const active = []
afterEach(() => {
  for (const w of active.splice(0)) w.stop()
  vi.unstubAllGlobals()
})
test('local and historical content stays encrypted in IndexedDB and reopens', async () => {
  vi.stubGlobal('crypto', webcrypto)
  const w = await Workspace.start()
  active.push(w)
  const id = w.book.create({ title: '个人笔记', body: '我的机密正文' })
  await w.flush()
  await w.snapshot(id, w.book.markdown(id))
  expect(w.saved.value).toBe(true)
  const saved = await records(w.scope)
  expect(saved.length).toBeGreaterThan(0)
  expect(JSON.stringify(saved)).not.toContain('我的机密正文')
  expect(JSON.stringify(await records(w.scope + ':' + id, 'history'))).not.toContain('我的机密正文')
  expect(w.key.extractable).toBe(false)
  const next = await Workspace.start()
  active.push(next)
  expect(next.book.markdown(id)).toContain('我的机密正文')
  expect((await next.history(id))[0].body).toContain('我的机密正文')
})
test('interrupted cloud writes remain queued and resend identical ciphertext', async () => {
  vi.stubGlobal('crypto', webcrypto)
  vi.stubGlobal(
    'WebSocket',
    class {
      close() {}
    },
  )
  const key = await newKey()
  const doc = new Book()
  seed(doc)
  const initial = await seal(key, 'log:demo', Y.encodeStateAsUpdate(doc.doc))
  const changes = [{ id: 'initial', data: initial, seq: 1 }]
  const post = vi
    .fn()
    .mockRejectedValueOnce(Error('offline'))
    .mockImplementationOnce(async (_, entry) => changes.push({ ...entry, seq: 2 }))
  const mock = {
    user: { uid: 'team' },
    dev: { id: 'device' },
    epoch: 'demo',
    role: 'editor',
    key,
    online: true,
    changes: async (cursor) => ({ entries: changes.filter((p) => p.seq > cursor), more: false }),
    post,
  }
  const w = await Workspace.start(mock)
  active.push(w)
  w.book.update('start', { title: '断网重试' })
  await w.flush()
  w.book.setBody('start', '本地加密')
  await expect(w.sync()).rejects.toThrow('offline')
  expect(w.pending.value).toBe(true)
  await w.sync()
  expect(w.pending.value).toBe(false)
  expect(post.mock.calls[0]).toEqual(post.mock.calls[1])
  Y.applyUpdate(doc.doc, await open(key, 'log:demo', changes[1].data))
  expect(doc.get('start').title).toBe('断网重试')
  expect(doc.markdown('start')).toContain('本地加密')
})

test('a failed team login check never silently switches to a personal notebook', async () => {
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(Error('unreachable')))
  await expect(startupSession(true, false)).rejects.toThrow('无法连接团队空间')
  await expect(startupSession(true, true)).rejects.toThrow('无法连接团队空间')
  expect((await startupSession(false, false)).session.mode).toBe('local')
})
