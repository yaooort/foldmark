import 'fake-indexeddb/auto'
import { createHash } from 'node:crypto'
import { test, expect } from 'vitest'
import { Miniflare, convertV4MiniflareOptions, Response } from 'miniflare'
import { build } from 'esbuild'
import { strToU8, zipSync } from 'fflate'
import * as Y from 'yjs'
import { newDevice, newKey, exportKey, seal, open, wrap, unwrap } from '../src/core/crypto'
import { Book } from '../src/core/book'
import { recoverArchive } from '../src/core/cloud'

const origin = 'https://test.example'
const uuid = () => crypto.randomUUID()

// Real Worker, SQLite, WebSockets, OAuth handler and browser crypto. Only GitHub is simulated.
test('two writers, reader permissions, archive round-trip and key rotation', async () => {
  const bundle = await build({
    entryPoints: ['worker/index.ts'],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'browser',
    external: ['cloudflare:workers'],
    target: 'es2022',
  })
  const loginCode = uuid()
  const files = {}
  let isPrivate = false
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      script: bundle.outputFiles[0].text,
      compatibilityDate: '2026-05-01',
      durableObjects: { WORKSPACE: { className: 'Workspace', useSQLite: true } },
      bindings: {
        OWNER_ID: '1',
        GOOGLE_CLIENT_ID: 'fake',
        GOOGLE_CLIENT_SECRET: uuid(),
        ADMIN_HASH: createHash('sha256').update(loginCode).digest('hex'),
        SESSION_SECRET: uuid(),
        OAUTH_ID: 'mock',
        OAUTH_SECRET: uuid(),
        DATA_REPO: 'tests/data',
        REPO_TOKEN: uuid(),
      },
      outboundService: async (req) => {
        const url = new URL(req.url)
        if (url.hostname === 'openidconnect.googleapis.com')
          return Response.json({ sub: '42', email: 'writer@example.test', email_verified: true })
        if (url.pathname === '/login/oauth/access_token' || url.hostname === 'oauth2.googleapis.com') {
          const values = new URLSearchParams(await req.text())
          if (!values.get('code_verifier')) return new Response('', { status: 400 })
          return Response.json({ access_token: values.get('code') })
        }
        if (url.pathname === '/user') {
          const id = Number(req.headers.get('authorization').split(' ')[1])
          return Response.json({ id, login: 'member' + id })
        }
        if (url.pathname === '/repos/tests/data') return Response.json({ private: isPrivate })
        if (req.method === 'PUT' && url.pathname.startsWith('/repos/tests/data/contents/')) {
          const key = 'data-main/' + url.pathname.split('/contents/')[1]
          const { content } = await req.json()
          files[key] = strToU8(atob(content))
          return Response.json({ ok: true })
        }
        return new Response('', { status: 403 })
      },
    }),
  )
  const sockets = []
  try {
    const send = (url, options = {}) =>
      mf.dispatchFetch(origin + '/api/' + url, { redirect: 'manual', ...options })
    const epoch = uuid()
    async function client(id) {
      const device = await newDevice()
      const login = await send('login')
      const args = new URL(login.headers.get('location')).searchParams
      expect(args.get('code_challenge_method')).toBe('S256')
      const callback = await send('callback?state=' + args.get('state') + '&code=' + id, {
        headers: { Cookie: login.headers.get('set-cookie').split(';')[0] },
      })
      expect(callback.status).toBe(302)
      const headers = {
        origin,
        Cookie: callback.headers.get('set-cookie').split(';')[0],
        'X-Device': device.id,
      }
      const request = (url, body) =>
        send(url, {
          method: body ? 'POST' : 'GET',
          headers,
          body: body ? JSON.stringify({ epoch, ...body }) : undefined,
        })
      const ok = async (url, body) => {
        const r = await request(url, body)
        const result = await r.json()
        expect(r.status, url + ' ' + (result.error || '')).toBe(200)
        return result
      }
      const register = () => ok('register', { pub: device.pub })
      const socket = async () => {
        const r = await send('socket?device=' + device.id + '&epoch=' + epoch, {
          headers: { ...headers, Upgrade: 'websocket' },
        })
        expect(r.status).toBe(101)
        const ws = r.webSocket
        ws.accept()
        sockets.push(ws)
        return ws
      }
      return { device, register, request, ok, socket, headers }
    }
    const direct = (code) =>
      send('access', { method: 'POST', headers: { origin }, body: JSON.stringify({ code }) })
    const userWithCookie = async (cookie) =>
      (await (await send('session', { headers: { Cookie: cookie } })).json()).user
    const codeLogin = await direct(loginCode)
    expect((await userWithCookie(codeLogin.headers.get('set-cookie').split(';')[0])).owner).toBe(true)
    expect((await direct('wrong')).status).toBe(403)
    const google = await send('google/login')
    const state = new URL(google.headers.get('location')).searchParams.get('state')
    const headers = { Cookie: google.headers.get('set-cookie').split(';')[0] }
    expect((await send('callback?code=test&state=' + state, { headers })).status).toBe(403)
    const verified = await send('google/callback?code=test&state=' + state, { headers })
    expect((await userWithCookie(verified.headers.get('set-cookie').split(';')[0])).uid).toBe(
      'google-42',
    )
    const a = await client(1),
      b = await client(2),
      viewer = await client(3)
    expect((await send('status')).status).toBe(401)
    expect(
      (
        await send('update', {
          headers: { ...a.headers, origin: 'https://other.example' },
          method: 'POST',
        })
      ).status,
    ).toBe(403)
    expect((await a.register()).role).toBe('pending')
    const key = await newKey(),
      doc = new Book()
    doc.create({ title: '私密页面', body: '团队文字', id: 'home' })
    const aad = 'log:' + epoch
    const snapshot = await seal(key, aad, Y.encodeStateAsUpdate(doc.doc))
    await a.ok('init', { wrapped: await wrap(key, a.device.pub), snapshot })
    const ticket = await a.ok('invite', { login: '小雨' })
    expect(await userWithCookie('__Host-fm=' + ticket.code)).toBeNull()
    const guest = await direct(ticket.code)
    expect((await userWithCookie(guest.headers.get('set-cookie').split(';')[0])).login).toBe('小雨')
    for (const c of [b, viewer]) {
      expect((await c.register()).role).toBe('pending')
      expect((await c.request('changes?epoch=' + epoch)).status).toBe(403)
      const { pub, id } = c.device
      await a.ok('approve', {
        id,
        role: c === viewer ? 'viewer' : 'editor',
        wrapped: await wrap(key, pub, id),
      })
    }
    expect((await viewer.request('update', { id: uuid(), data: snapshot })).status).toBe(403)
    const editorKey = await unwrap((await b.register()).wrapped, b.device.secret)
    const copy = new Book()
    for (const p of (await b.ok('changes?epoch=' + epoch)).entries)
      Y.applyUpdate(copy.doc, await open(editorKey, aad, p.data))
    expect(copy.markdown('home')).toContain('团队文字')
    const source = await a.socket(),
      peer = await b.socket()
    const vector = Y.encodeStateVector(doc.doc)
    const text = (book) => book.fragment('home').get(0).get(0)
    text(doc).insert(0, '甲')
    text(copy).insert(0, '乙')
    const left = await seal(key, aad, Y.encodeStateAsUpdate(doc.doc, vector))
    const right = await seal(editorKey, aad, Y.encodeStateAsUpdate(copy.doc, vector))
    const frame = new Promise((resolve) =>
      peer.addEventListener('message', (e) => resolve(JSON.parse(e.data)), { once: true }),
    )
    source.send(JSON.stringify({ t: 'live', data: left }))
    const live = await frame
    expect(live).toEqual({ t: 'live', data: left })
    Y.applyUpdate(copy.doc, await open(editorKey, aad, live.data))
    const write = { id: uuid(), data: left }
    await a.ok('update', write)
    await a.ok('update', write)
    await b.ok('update', { id: uuid(), data: right })
    const delta = await a.ok('changes?since=1&epoch=' + epoch)
    expect(delta.entries).toHaveLength(2)
    for (const p of delta.entries) Y.applyUpdate(doc.doc, await open(key, aad, p.data))
    expect(doc.markdown('home')).toEqual(copy.markdown('home'))
    expect(doc.markdown('home')).toContain('甲')
    expect(doc.markdown('home')).toContain('乙')
    expect((await a.request('archive', {})).status).toBe(502)
    expect(Object.keys(files)).toHaveLength(0)
    isPrivate = true
    await a.ok('archive', {})
    expect(Object.keys(files)).toHaveLength(1)
    expect(new TextDecoder().decode(Object.values(files)[0])).not.toContain('私密页面')
    const recovered = await recoverArchive(
      new File([zipSync(files)], 'data.zip'),
      epoch + '.' + (await exportKey(key)),
    )
    expect(recovered.markdown('home')).toBe(doc.markdown('home'))
    const next = uuid(),
      fresh = await newKey(),
      keys = {}
    for (const c of [a, viewer]) keys[c.device.id] = await wrap(fresh, c.device.pub)
    const rotate = {
      id: b.device.id,
      next,
      keys,
      snapshot: await seal(fresh, 'log:' + next, Y.encodeStateAsUpdate(doc.doc)),
    }
    expect((await a.request('revoke', { ...rotate, cursor: 1 })).status).toBe(409)
    await a.ok('revoke', { ...rotate, cursor: 3 })
    expect((await b.request('changes?epoch=' + next)).status).toBe(403)
    const after = await viewer.ok('changes?epoch=' + next)
    expect(after.entries).toHaveLength(1)
    await expect(open(editorKey, 'log:' + next, after.entries[0].data)).rejects.toThrow()
  } finally {
    for (const s of sockets)
      try {
        s.close()
      } catch {}
    await mf.dispose()
  }
}, 30000)
