import * as Y from 'yjs'
import {
  Awareness,
  applyAwarenessUpdate,
  encodeAwarenessUpdate,
  removeAwarenessStates,
} from 'y-protocols/awareness'
import { ref } from 'vue'
import { Book, uuid, isolate } from './book'
import { Cloud, type Member, type Status } from './cloud'
import { open, seal, unlockVault, unwrap } from './crypto'
import {
  Directory,
  context,
  encryptPage,
  settingsId,
  installLibrary,
  type PageTicket,
  type Snapshot,
  type Access,
  type PagePacket,
} from './library'
import { pref, records, replace, save, setPref, type RecordData } from './storage'
import { Workspace } from './sync'

const remote = Symbol('remote')
type Replica = {
  book: Book
  key?: CryptoKey
  ticket?: PageTicket
  cursor: number
  updates: Uint8Array[]
}
type Stored = RecordData & {
  page: string
  version: string
  seq?: number
  create?: Omit<Snapshot, 'data'>
}
type Frame = { t: string; page: string; version: string; data: string }

export async function openWorkspace(cloud?: Cloud) {
  if (!cloud) return Workspace.start()
  if (!cloud.library) {
    if (!cloud.online) throw Error('首次升级逐页加密需要联网，请联网后刷新')
    if (cloud.role !== 'owner') throw Error('请先让管理员在原授权设备上打开团队空间，完成逐页加密升级')
    const legacy = await Workspace.start(cloud)
    try {
      await legacy.sync()
      const status = await cloud.status()
      if (status.cursor !== legacy.cursor) throw Error('升级前有新修改，请刷新后重试')
      await installLibrary(cloud, legacy.book, legacy.cursor, status.members)
    } finally {
      legacy.stop()
    }
    cloud = await Cloud.register(cloud.user)
  }
  return TeamSpace.start(cloud)
}

// One transport per team, one Y.Doc, encryption key and update stream per authorized page.
export class TeamSpace {
  readonly book = new Directory((id, book) => this.add(id, book))
  readonly awareness = new Awareness(this.book.doc)
  readonly saved = ref(true)
  readonly pending = ref(false)
  readonly connected = ref(false)
  readonly error = ref('')
  readonly revision = ref(0)
  readonly catalogRevision = ref(0)
  readonly scope: string
  readonly epoch: string
  readonly key: CryptoKey
  readonly canWrite: boolean
  private replicas = new Map<string, Replica>()
  private vault!: CryptoKey
  private task = Promise.resolve()
  private socket?: WebSocket
  private channel: BroadcastChannel
  private timers: number[] = []
  private stopped = false
  private staleChanges = false
  private saveTimer = 0
  private pullTimer = 0
  private presenceChanged = false
  private constructor(readonly cloud: Cloud) {
    this.epoch = cloud.epoch
    this.scope = 'pages-' + cloud.user.uid + '-' + this.epoch
    this.key = cloud.key
    this.canWrite = cloud.role !== 'viewer'
    this.channel = new BroadcastChannel('foldmark-' + this.scope)
  }
  static async start(cloud: Cloud) {
    const w = new TeamSpace(cloud)
    try {
      w.vault =
        cloud.role === 'owner'
          ? await unlockVault(cloud.key, cloud.epoch, cloud.library!.locked!)
          : cloud.dev.secret
      await w.refresh(true, !cloud.online)
      w.channel.onmessage = (e) => w.receive(e.data)
      w.awareness.on('update', (_: unknown, origin: unknown) => {
        if (origin !== 'remote') w.presenceChanged = true
      })
      w.timers.push(window.setInterval(() => void w.presence().catch(w.report), 600))
      w.timers.push(
        window.setInterval(() => {
          if (w.pending.value) void w.sync().catch(w.report)
        }, 10000),
      )
      window.addEventListener('beforeunload', w.guard)
      window.addEventListener('pagehide', w.hide)
      document.addEventListener('visibilitychange', w.hide)
      w.connect()
      return w
    } catch (e) {
      w.stop()
      throw e
    }
  }
  private guard = (event: BeforeUnloadEvent) => {
    if (!this.saved.value) {
      event.preventDefault()
      event.returnValue = true
    }
  }
  private hide = () => {
    if (document.hidden) void this.sync().catch(this.report)
    else void this.flush().catch(this.report)
  }
  private report = (e: unknown) => {
    this.error.value = e instanceof Error ? e.message : '同步失败'
  }
  private queue(action: () => Promise<void>) {
    const next = this.task.then(async () => {
      if (!this.stopped) await action()
    })
    this.task = next.catch(this.report)
    return next
  }
  role(id: string) {
    void this.revision.value
    const r = this.replicas.get(id)
    return r && (r.ticket?.role ?? (this.cloud.role === 'owner' ? 'owner' : 'editor'))
  }
  canEdit(id: string) {
    const role = this.role(id)
    return role === 'owner' || role === 'editor'
  }
  version(id: string) {
    void this.revision.value
    return this.replicas.get(id)?.ticket?.version || ''
  }
  private watch(id: string, r: Replica) {
    this.replicas.set(id, r)
    r.book.doc.on('update', (data: Uint8Array, origin: unknown) => {
      if (origin === remote || this.stopped || !this.canEdit(id)) return
      r.updates.push(data)
      this.dirty()
    })
    this.revision.value++
  }
  private dirty() {
    this.saved.value = false
    this.pending.value = true
    if (!this.saveTimer)
      this.saveTimer = window.setTimeout(() => {
        this.saveTimer = 0
        void this.flush().catch(this.report)
      }, 250)
  }
  private add(id: string, book: Book) {
    this.watch(id, { book, cursor: 0, updates: [] })
    this.dirty()
  }
  private async store(record: Stored) {
    await save(this.scope, record)
  }
  private async persist() {
    for (const [page, r] of this.replicas) {
      if (r.ticket && !r.updates.length) continue
      const count = r.updates.length
      if (!r.ticket) {
        const { dev, role, user } = this.cloud
        const author: Member = { role, id: dev.id, pub: dev.pub, uid: user.uid, login: user.login }
        const access: Access[] = role === 'owner' ? [] : [{ page, device: dev.id, role: 'editor' }]
        const { snapshot, key } = await encryptPage(
          this.epoch,
          this.cloud.library!.pub,
          page,
          r.book,
          access,
          [author],
        )
        const { data, ...create } = snapshot
        await this.store({ id: uuid(), page, version: create.version, data, create, pending: true })
        r.key = key
        r.ticket = {
          page,
          version: create.version,
          wrapped: create.grants[0]?.wrapped || create.backup,
          role: role === 'owner' ? 'owner' : 'editor',
          head: 0,
        }
      } else {
        const { version } = r.ticket
        const data = await seal(
          r.key!,
          'log:' + context(this.epoch, page, version),
          Y.mergeUpdates(r.updates.slice(0, count)),
        )
        await this.store({ id: uuid(), page, version, data, pending: true })
        this.broadcast({ t: 'live', page, version, data })
      }
      r.updates.splice(0, count)
    }
    this.saved.value = ![...this.replicas.values()].some((r) => !r.ticket || r.updates.length)
  }
  flush() {
    return this.queue(() => this.persist())
  }
  private async apply(row: Pick<Stored, 'page' | 'version' | 'data' | 'seq'>, persist = false) {
    const r = this.replicas.get(row.page)
    if (!r?.key || r.ticket?.version !== row.version) return
    const update = await open(r.key, 'log:' + context(this.epoch, row.page, row.version), row.data)
    Y.applyUpdate(r.book.doc, update, remote)
    if (persist) await this.store({ ...row, id: 'remote-' + row.seq, pending: false })
    r.cursor = Math.max(r.cursor, row.seq || 0)
  }
  private async refresh(boot = false, offline = false) {
    const name = 'catalog:' + this.scope
    const tickets: PageTicket[] = offline ? (await pref(name)) || [] : (await this.cloud.pages()).pages
    const catalog = new Map(tickets.map((t) => [t.page, t]))
    const disk = (await records(this.scope)) as Stored[]
    const pending = disk.filter((row) => row.pending)
    for (const row of pending) {
      if (row.create && !catalog.has(row.page))
        catalog.set(row.page, {
          page: row.page,
          version: row.version,
          head: 0,
          role: this.cloud.role === 'owner' ? 'owner' : 'editor',
          wrapped: row.create.grants[0]?.wrapped || row.create.backup,
        })
    }
    const obsolete: string[] = []
    for (const row of disk)
      if (catalog.get(row.page)?.version !== row.version) {
        if (row.pending) this.staleChanges = true
        else obsolete.push(row.id)
      }
    this.pending.value =
      !this.saved.value || pending.some((row) => catalog.get(row.page)?.version === row.version)
    for (const [page, r] of this.replicas) {
      if (!r.ticket || catalog.get(page)?.version === r.ticket.version) continue
      if (r.updates.length) await this.persist()
      this.replicas.delete(page)
      this.book.detach(page)
      this.revision.value++
    }
    const loaded = new Set<string>()
    for (const t of catalog.values()) {
      const r = this.replicas.get(t.page)
      if (r) {
        if (r.ticket) r.ticket = t
        continue
      }
      const key = await unwrap(t.wrapped, this.vault)
      const book = t.page === settingsId ? this.book : new Book()
      this.watch(t.page, { book, key, ticket: t, cursor: 0, updates: [] })
      if (t.page !== settingsId) this.book.attach(t.page, book)
      loaded.add(t.page)
    }
    if (boot || loaded.size) for (const row of disk) if (loaded.has(row.page)) await this.apply(row)
    if (offline) return
    await setPref(name, tickets)
    if (obsolete.length) await replace(this.scope, obsolete)
    for (;;) {
      const pages = []
      for (const t of tickets) {
        const since = this.replicas.get(t.page)!.cursor
        if (since < t.head) pages.push({ page: t.page, version: t.version, since })
        if (pages.length === 100) break
      }
      if (!pages.length) break
      const { entries } = await this.cloud.post<{ entries: PagePacket[] }>('read-pages', { pages })
      if (!entries.length) throw Error('文档日志不完整，请重新同步')
      for (const row of entries) await this.apply(row, true)
    }
    if (disk.length > 160) await this.compact(disk)
    this.catalogRevision.value++
  }
  private async compact(disk: Stored[]) {
    const groups = new Map<string, Stored[]>()
    for (const row of disk)
      if (!row.pending && row.version === this.version(row.page)) {
        if (!groups.has(row.page)) groups.set(row.page, [])
        groups.get(row.page)!.push(row)
      }
    for (const [page, rows] of groups)
      if (rows.length >= 100) {
        const version = this.version(page),
          key = this.replicas.get(page)!.key!,
          aad = 'log:' + context(this.epoch, page, version)
        const updates = []
        for (const row of rows) updates.push(await open(key, aad, row.data))
        const data = await seal(key, aad, Y.mergeUpdates(updates))
        const compacted: Stored = {
          id: uuid(),
          page,
          version,
          data,
          seq: Math.max(...rows.map((r) => r.seq || 0)),
          pending: false,
        }
        await replace(
          this.scope,
          rows.map((r) => r.id),
          compacted,
        )
      }
  }
  // Combine keystrokes by document and key version only. Save each batch before sending so
  // a disconnected client can retry it with the same ID and ciphertext.
  private async pushEdits(rows: Stored[], done: string[]) {
    const groups = new Map<string, Stored[]>()
    for (const entry of rows) {
      if (entry.create || !this.canEdit(entry.page) || this.version(entry.page) !== entry.version)
        continue
      if (!groups.has(entry.page)) groups.set(entry.page, [])
      groups.get(entry.page)!.push(entry)
    }
    for (const [page, entries] of groups) {
      const key = this.replicas.get(page)!.key!
      while (entries.length) {
        const chunk: Stored[] = []
        let size = 0
        while (entries.length && (!size || size + entries[0].data.length < 5_600_000)) {
          const row = entries.shift()!
          size += row.data.length
          chunk.push(row)
        }
        let batch = chunk[0]
        if (chunk.length > 1) {
          const aad = 'log:' + context(this.epoch, page, batch.version)
          const updates = []
          for (const row of chunk) updates.push(await open(key, aad, row.data))
          batch = { ...batch, id: uuid(), data: await seal(key, aad, Y.mergeUpdates(updates)) }
          await replace(
            this.scope,
            chunk.map((row) => row.id),
            batch,
          )
        }
        const { id, data, version } = batch
        await this.cloud.post('edit-page', { id, data, page, version })
        done.push(id)
      }
    }
  }
  sync() {
    return this.queue(async () => {
      await this.persist()
      const push = async () => {
        await this.refresh()
        const pending = ((await records(this.scope)) as Stored[]).filter(
          (p) => p.pending && this.version(p.page) === p.version,
        )
        if (!pending.length) return
        const created = pending.filter((p) => p.create)
        const done: string[] = []
        while (created.length) {
          const pages: Snapshot[] = []
          let size = 0
          while (created.length && pages.length < 100 && size + created[0].data.length < 7500000) {
            const p = created.shift()!
            pages.push({ ...p.create!, data: p.data })
            done.push(p.id)
            size += p.data.length + 2048
          }
          if (!pages.length) throw Error('单页过大，请拆分附件')
          await this.cloud.post('create-pages', { pages })
        }
        await this.pushEdits(pending, done)
        await this.refresh()
        if (done.length) await replace(this.scope, done)
        this.pending.value =
          !this.saved.value ||
          ((await records(this.scope)) as Stored[]).some(
            (row) => row.pending && this.version(row.page) === row.version,
          )
      }
      if (navigator.locks) await navigator.locks.request('push-' + this.scope, push)
      else await push()
      this.error.value = this.staleChanges ? '权限已更改，有旧版未同步修改，不能自动合并。' : ''
    })
  }
  private connect() {
    if (this.stopped) return
    const u = new URL('/api/socket', location.href)
    u.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
    u.searchParams.set('epoch', this.epoch)
    u.searchParams.set('device', this.cloud.dev.id)
    const socket = (this.socket = new WebSocket(u))
    socket.onopen = () => {
      this.connected.value = true
      this.presenceChanged = true
      void this.sync().catch(this.report)
    }
    socket.onmessage = (e) => this.receive(JSON.parse(e.data))
    socket.onclose = (e) => {
      this.connected.value = false
      if (e.code === 4003 || e.code === 4001) {
        this.error.value = '设备或登录授权已更改，请刷新页面'
        if (e.code === 4003 && !this.stopped && this.saved.value && !this.pending.value)
          location.reload()
      } else if (!this.stopped) this.timers.push(window.setTimeout(() => this.connect(), 5000))
    }
  }
  private broadcast(frame: Frame) {
    if (this.stopped) return
    this.channel.postMessage(frame)
    if (
      frame.t === 'live' &&
      ![...this.awareness.getStates()].some(
        ([id, state]) => id !== this.awareness.clientID && state.page === frame.page,
      )
    )
      return
    if (
      this.socket?.readyState === 1 &&
      frame.data.length < 240000 &&
      this.socket.bufferedAmount < 1000000
    )
      this.socket.send(JSON.stringify(frame))
  }
  private async presence() {
    if (!this.presenceChanged || this.stopped) return
    const page = this.awareness.getLocalState()?.page
    const r = this.replicas.get(page)
    if (!r?.key || !r.ticket) return
    this.presenceChanged = false
    const version = r.ticket.version
    const data = await seal(
      r.key,
      'presence:' + context(this.epoch, page, version),
      encodeAwarenessUpdate(this.awareness, [this.awareness.clientID]),
    )
    this.broadcast({ t: 'presence', page, version, data })
  }
  private receive(frame: Frame) {
    if (frame.t === 'catalog' || frame.t === 'changed') {
      if (!this.pullTimer)
        this.pullTimer = window.setTimeout(() => {
          this.pullTimer = 0
          void this.queue(async () => {
            await this.persist()
            await this.refresh()
          }).catch(this.report)
        }, 100)
      return
    }
    const { page, version, data } = frame
    if (this.version(page) !== version) return
    void this.queue(async () => {
      if (this.version(page) !== version) return
      if (frame.t === 'live') await this.apply(frame)
      else if (frame.t === 'presence' && this.awareness.getLocalState()?.page === page) {
        const key = this.replicas.get(page)!.key!
        const known = this.awareness.getStates().size
        applyAwarenessUpdate(
          this.awareness,
          await open(key, 'presence:' + context(this.epoch, page, version), data),
          'remote',
        )
        if (known < this.awareness.getStates().size) this.presenceChanged = true
      }
    }).catch(this.report)
  }
  leavePage() {
    removeAwarenessStates(
      this.awareness,
      [...this.awareness.getStates().keys()].filter((id) => id !== this.awareness.clientID),
      'remote',
    )
    this.awareness.setLocalStateField('page', '')
  }
  private async rotate(id: string, access: Access[], members: Member[]) {
    const r = this.replicas.get(id)
    if (!r?.key || !r.cursor || r.updates.length) throw Error('请等待文档同步完成')
    // Start an independent history. Newly shared readers cannot recover deleted attachments.
    const clean = isolate(this.book, id)
    try {
      return (
        await encryptPage(this.epoch, this.cloud.library!.pub, id, clean, access, members, r.cursor)
      ).snapshot
    } finally {
      clean.destroy()
    }
  }
  async share(id: string, access: Access[], status: Status) {
    if (this.cloud.role !== 'owner') throw Error('需要管理员权限')
    await this.sync()
    if (this.version(id) !== status.versions[id]) throw Error('权限已更新，请刷新后重试')
    const snapshot = await this.rotate(id, access, status.members)
    await this.cloud.post('permissions', { pages: [snapshot] })
    await this.queue(() => this.refresh())
  }
  async revoke(peer: Member) {
    await this.sync()
    const status = await this.cloud.status()
    if (peer.role === 'owner') {
      const heads = new Map([...this.replicas].map(([page, r]) => [page, r.cursor]))
      await installLibrary(
        this.cloud,
        this.book,
        status.cursor,
        status.members,
        peer.id,
        heads,
        status.permissions,
      )
      return
    }
    const pages = []
    for (const g of status.permissions)
      if (g.device === peer.id) {
        const users = status.permissions.filter((p) => p.page === g.page && p.device !== peer.id)
        pages.push(await this.rotate(g.page, users, status.members))
      }
    await this.cloud.post('permissions', { pages, remove: peer.id })
    await this.queue(() => this.refresh())
  }
  async history(id: string) {
    const r = this.replicas.get(id)
    if (!r?.key || !r.ticket) return []
    const version = r.ticket.version
    const list = await records(this.scope + ':' + id + ':' + version, 'history')
    const entries = []
    for (const row of list.reverse()) {
      const bytes = await open(r.key, 'history:' + context(this.epoch, id, version), row.data)
      entries.push({ at: Number(row.id), body: new TextDecoder().decode(bytes) })
    }
    return entries
  }
  async snapshot(id: string, body: string) {
    if (!this.canEdit(id) || !body) return
    const r = this.replicas.get(id)
    if (!r?.key || !r.ticket) return
    const version = r.ticket.version,
      list = await this.history(id)
    if (list[0]?.body === body) return
    const data = await seal(
      r.key,
      'history:' + context(this.epoch, id, version),
      new TextEncoder().encode(body),
    )
    await replace(
      this.scope + ':' + id + ':' + version,
      list.slice(19).map((r) => String(r.at)),
      { id: String(Date.now()), data, pending: false },
      'history',
    )
  }
  stop() {
    this.stopped = true
    for (const timer of [...this.timers, this.saveTimer, this.pullTimer]) window.clearInterval(timer)
    document.removeEventListener('visibilitychange', this.hide)
    window.removeEventListener('beforeunload', this.guard)
    window.removeEventListener('pagehide', this.hide)
    this.socket?.close()
    this.channel.close()
    this.awareness.destroy()
    this.book.destroy()
  }
}
