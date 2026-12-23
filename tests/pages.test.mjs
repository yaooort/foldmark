import 'fake-indexeddb/auto'
import { createHash } from 'node:crypto'
import { test, expect, vi } from 'vitest'
import { Miniflare, convertV4MiniflareOptions, Response } from 'miniflare'
import { build } from 'esbuild'
import { strToU8, zipSync } from 'fflate'
import * as Y from 'yjs'
import { newKey, exportKey, seal, open, wrap, unwrap } from '../src/core/crypto'
import { Book, uuid, seed } from '../src/core/book'
import { Cloud, recoverArchive } from '../src/core/cloud'
import { openWorkspace } from '../src/core/team'
import { context } from '../src/core/library'
import { importFiles, exportZip, unpack } from '../src/core/transfer'

test('legacy migration, document isolation, real device grants, rotation and offline archive recovery', async () => {
  const login = uuid(),
    origin = 'https://notebook.test'
  const bundle = await build({
    entryPoints: ['worker/index.ts'],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'browser',
    external: ['cloudflare:workers'],
    target: 'es2022',
  })
  const files = {}
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      script: bundle.outputFiles[0].text,
      compatibilityDate: '2026-05-01',
      durableObjects: { WORKSPACE: { className: 'Workspace', useSQLite: true } },
      bindings: {
        OWNER_ID: '1',
        SESSION_SECRET: uuid(),
        ADMIN_HASH: createHash('sha256').update(login).digest('hex'),
        DATA_REPO: 'fake/private',
        REPO_TOKEN: uuid(),
      },
      outboundService: async (req) => {
        const path = new URL(req.url).pathname
        if (path === '/repos/fake/private') return Response.json({ private: true })
        if (req.method === 'PUT' && path.startsWith('/repos/fake/private/contents/')) {
          files['data-main/' + path.split('/contents/')[1]] = strToU8(atob((await req.json()).content))
          return Response.json({ ok: true })
        }
        return new Response('', { status: 403 })
      },
    }),
  )
  const clients = [],
    sockets = []
  try {
    const cookies = new Map()
    let current = ''
    const request = (url, options = {}) => {
      const device = options.headers?.['X-Device']
      if (device && !cookies.has(device)) cookies.set(device, current)
      return mf.dispatchFetch(origin + url, {
        ...options,
        headers: { origin, Cookie: cookies.get(device) || current, ...options.headers },
      })
    }
    const connect = async (code) => {
      const r = await request('/api/access', { method: 'POST', body: JSON.stringify({ code }) })
      expect(r.status).toBe(200)
      current = r.headers.get('set-cookie').split(';')[0]
      const { user } = await (await request('/api/session')).json()
      return Cloud.register(user)
    }
    const start = async (cloud) => {
      const space = await openWorkspace(cloud)
      clients.push(space)
      return space
    }
    const socket = async (cloud) => {
      const r = await request('/api/socket?device=' + cloud.dev.id + '&epoch=' + cloud.epoch, {
        headers: { 'X-Device': cloud.dev.id, Upgrade: 'websocket' },
      })
      expect(r.status).toBe(101)
      const ws = r.webSocket
      ws.accept()
      sockets.push(ws)
      const frames = []
      ws.addEventListener('message', (e) => frames.push(JSON.parse(e.data)))
      return { ws, frames }
    }
    vi.stubGlobal('fetch', request)
    vi.stubGlobal(
      'window',
      Object.assign(new EventTarget(), { setTimeout, clearTimeout, setInterval, clearInterval }),
    )
    vi.stubGlobal('document', new EventTarget())
    vi.stubGlobal('location', new URL(origin))
    vi.stubGlobal(
      'WebSocket',
      class {
        close() {}
      },
    )
    const owner = await connect(login)
    const legacy = new Book(),
      oldKey = await newKey(),
      oldEpoch = uuid()
    seed(legacy)
    const publicFile = legacy.addFile('图.png', new Uint8Array([7, 8]))
    const secretFile = legacy.addFile('秘密文件.txt', strToU8('私密附件内容'))
    legacy.setBody('notes', '![图](' + publicFile + ')\n\n共同写作')
    legacy.setBody('ideas', '[机密](' + secretFile + ')')
    legacy.update('ideas', { title: '未授权子页' })
    await request('/api/init', {
      method: 'POST',
      headers: { 'X-Device': owner.dev.id },
      body: JSON.stringify({
        epoch: oldEpoch,
        wrapped: await wrap(oldKey, owner.dev.pub),
        snapshot: await seal(oldKey, 'log:' + oldEpoch, Y.encodeStateAsUpdate(legacy.doc)),
      }),
    })
    const admin = await start(await Cloud.register(owner.user))
    const c = admin.cloud
    expect(c.epoch).not.toBe(oldEpoch)
    expect(admin.book.all()).toHaveLength(6)
    expect(admin.book.markdown('notes')).toEqual(legacy.markdown('notes'))
    expect(admin.book.forPage('notes').files.size).toBe(1)
    expect(admin.book.forPage('ideas').files.size).toBe(1)
    expect(admin.book.forPage('notes').pages.has('ideas')).toBe(false)
    expect(admin.book.get('ideas').parent).toBe('notes')
    await expect(c.changes(0)).rejects.toThrow()
    await expect(c.post('update', { id: uuid(), data: 'X'.repeat(44) })).rejects.toThrow()
    const join = async (name, role) => {
      const device = await connect((await c.post('invite', { login: name })).code)
      expect(device.role).toBe('pending')
      await expect(device.pages()).rejects.toThrow()
      const member = (await c.status()).members.find((m) => m.id === device.dev.id)
      await c.approve(member, role)
      const cloud = await Cloud.register(device.user)
      expect(cloud.key).toBeUndefined()
      expect(cloud.library.locked).toBeUndefined()
      return start(cloud)
    }
    const editor = await join('小雨', 'editor'),
      outsider = await join('小风', 'viewer')
    const guest = editor.cloud
    expect(editor.book.all()).toHaveLength(0)
    expect((await guest.pages()).pages).toHaveLength(0)
    const permission = (role) => [{ page: 'notes', role, device: guest.dev.id }]
    const access = async (role) => {
      await admin.share('notes', role ? permission(role) : [], await c.status())
      await editor.sync()
    }
    await access('viewer')
    expect(editor.book.all().map((p) => p.id)).toEqual(['notes'])
    expect(editor.book.forPage('notes').files.has(secretFile.slice(7))).toBe(false)
    expect(editor.canEdit('notes')).toBe(false)
    const [ticket] = (await guest.pages()).pages
    const oldPageKey = await unwrap(ticket.wrapped, guest.dev.secret)
    const data = await seal(
      oldPageKey,
      'log:' + context(c.epoch, 'notes', ticket.version),
      Y.encodeStateAsUpdate(editor.book.forPage('notes').doc),
    )
    const forged = { id: uuid(), page: 'notes', version: ticket.version, data }
    await expect(guest.post('edit-page', forged)).rejects.toThrow('权限')
    await expect(guest.post('permissions', { pages: [] })).rejects.toThrow()
    await expect(
      guest.post('read-pages', {
        pages: [{ page: 'ideas', version: admin.version('ideas'), since: 0 }],
      }),
    ).rejects.toThrow('权限')
    await expect(
      outsider.cloud.post('read-pages', { pages: [{ ...forged, since: 0 }] }),
    ).rejects.toThrow('权限')
    const a = await socket(c),
      e = await socket(guest),
      other = await socket(outsider.cloud)
    e.ws.send(JSON.stringify({ ...forged, t: 'live' }))
    e.ws.send(JSON.stringify({ ...forged, t: 'presence' }))
    await expect.poll(() => a.frames.some((p) => p.t === 'presence')).toBe(true)
    expect(a.frames.some((p) => p.t === 'live')).toBe(false)
    expect(other.frames).toHaveLength(0)
    await access('editor')
    expect(editor.canEdit('notes')).toBe(true)
    expect(editor.version('notes')).not.toBe(ticket.version)
    await expect(guest.post('edit-page', forged)).rejects.toThrow()
    const v = editor.version('notes')
    e.ws.send(JSON.stringify({ t: 'live', page: 'notes', version: v, data }))
    await expect.poll(() => a.frames.some((p) => p.t === 'live')).toBe(true)
    expect(other.frames.some((p) => p.page)).toBe(false)
    editor.book.update('notes', { title: '已授权修改' })
    await editor.flush()
    editor.book.setBody('notes', '共同写作 2')
    const child = editor.book.create({
      title: '创作者私有',
      parent: 'notes',
      body: '只有管理员和创建者',
    })
    const post = guest.post.bind(guest)
    let interrupted
    guest.post = async (path, body) => {
      if (path === 'edit-page') {
        interrupted = body
        await post(path, body)
        throw Error('response lost')
      }
      return post(path, body)
    }
    await expect(editor.sync()).rejects.toThrow('response lost')
    expect(editor.pending.value).toBe(true)
    guest.post = async (path, body) => {
      if (path === 'edit-page') expect(body).toEqual(interrupted)
      return post(path, body)
    }
    await editor.sync()
    guest.post = post
    expect(editor.pending.value).toBe(false)
    await admin.sync()
    expect(admin.book.get('notes').title).toBe('已授权修改')
    expect(admin.book.markdown('notes')).toContain('共同写作 2')
    expect(admin.book.get(child).title).toBe('创作者私有')
    expect((await outsider.cloud.pages()).pages).toHaveLength(0)
    await access()
    expect(editor.book.get('notes')).toBeUndefined()
    expect(editor.book.get(child).title).toBe('创作者私有')
    expect(editor.book.parentChain(child).map((p) => p.id)).toEqual([child])
    await expect(
      guest.post('edit-page', { ...forged, version: admin.version('notes') }),
    ).rejects.toThrow()
    const rotated = admin.version('notes')
    const { entries } = await c.post('read-pages', {
      pages: [{ page: 'notes', version: rotated, since: 0 }],
    })
    await expect(
      open(oldPageKey, 'log:' + context(c.epoch, 'notes', rotated), entries[0].data),
    ).rejects.toThrow()
    await expect(
      open(oldKey, 'log:' + context(c.epoch, 'notes', rotated), entries[0].data),
    ).rejects.toThrow()
    const imported = importFiles(
      admin.book,
      new Map([
        ['父.md', strToU8('# 父\n\n内容')],
        ['父/子.md', strToU8('# 子\n\n![插图](图.png)')],
        ['父/图.png', new Uint8Array([1, 2, 3])],
      ]),
      '',
      true,
    )
    expect(imported.count).toBe(2)
    const bytes = new Uint8Array(1_700_000)
    for (let i = 0; i < bytes.length; i += 65536) crypto.getRandomValues(bytes.subarray(i, i + 65536))
    const article = admin.book.create({ title: '分块附件', body: '' })
    const largeAsset = admin.book.forPage(article).addFile('sample.bin', bytes)
    admin.book.setBody(article, '[下载](' + largeAsset + ')')
    await admin.sync()
    expect((await guest.pages()).pages).toHaveLength(1)
    await admin.revoke((await c.status()).members.find((m) => m.id === guest.dev.id))
    await expect(guest.pages()).rejects.toThrow()
    await c.post('archive', {})
    await c.post('archive', {})
    expect(Object.keys(files)).toHaveLength(2)
    const zip = new File([zipSync(files)], 'data.zip')
    const old = await recoverArchive(zip, oldEpoch + '.' + (await exportKey(oldKey)))
    expect(old.markdown('notes')).toEqual(legacy.markdown('notes'))
    const recovered = await recoverArchive(zip, c.epoch + '.' + (await exportKey(c.key)))
    expect(recovered.all()).toEqual(admin.book.all())
    expect(recovered.markdown('notes')).toContain('共同写作 2')
    expect(recovered.get(child).title).toBe('创作者私有')
    expect(Buffer.compare(recovered.forPage(article).files.get(largeAsset.slice(7)).bytes, bytes)).toBe(
      0,
    )
    expect(
      Object.keys(Object.fromEntries(unpack(exportZip(recovered)))).some((p) => p.endsWith('图.png')),
    ).toBe(true)
    await expect(recoverArchive(zip, c.epoch + '.' + (await exportKey(oldKey)))).rejects.toThrow()
    const reopened = await start(await Cloud.register(c.user, true))
    expect(reopened.book.all()).toEqual(admin.book.all())
    legacy.destroy()
    old.destroy()
    recovered.destroy()
  } finally {
    for (const s of clients) s.stop()
    for (const ws of sockets)
      try {
        ws.close()
      } catch {}
    vi.unstubAllGlobals()
    await mf.dispose()
  }
}, 90000)
