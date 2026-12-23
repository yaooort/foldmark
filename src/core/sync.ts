import * as Y from 'yjs'
import { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate } from 'y-protocols/awareness'
import { ref } from 'vue'
import { Book, seed, uuid } from './book'
import { open, seal } from './crypto'
import { localKey, pref, records, replace, save, setPref, type RecordData } from './storage'
import { Cloud, type Packet } from './cloud'

const REMOTE = Symbol('peer')
export class Workspace {
  readonly book = new Book()
  readonly awareness = new Awareness(this.book.doc)
  readonly saved = ref(false)
  readonly pending = ref(false)
  readonly connected = ref(false)
  readonly error = ref('')
  readonly canWrite: boolean
  canEdit(_id: string) {
    return this.canWrite
  }
  readonly scope: string
  readonly epoch: string
  private channel: BroadcastChannel
  private socket?: WebSocket
  private updates: Uint8Array[] = []
  private awarenessChanged = false
  private localQueue = Promise.resolve()
  private incoming = Promise.resolve()
  private pushing?: Promise<void>
  private timers: number[] = []
  private stopped = false
  private dirty = false
  private persisted = 0
  private saving = 0
  cursor = 0
  private constructor(
    readonly key: CryptoKey,
    readonly cloud?: Cloud,
  ) {
    this.canWrite = cloud?.role !== 'viewer'
    this.epoch = cloud?.epoch || 'local'
    this.scope = cloud ? 'team-' + cloud.user.uid + '-' + cloud.epoch : 'local'
    this.channel = new BroadcastChannel('foldmark-' + this.scope)
  }
  static async start(cloud?: Cloud): Promise<Workspace> {
    if (!cloud && navigator.locks) {
      return navigator.locks.request('foldmark-seed', () => Workspace.load())
    }
    return Workspace.load(cloud)
  }
  private static async load(cloud?: Cloud) {
    const w = new Workspace(cloud?.key ?? (await localKey()), cloud)
    try {
      const rows = await records(w.scope)
      for (const r of rows)
        Y.applyUpdate(w.book.doc, await open(w.key, 'log:' + w.epoch, r.data), REMOTE)
      w.persisted = rows.length
      w.pending.value = rows.some((r) => r.pending)
      w.cursor = (await pref('cursor:' + w.scope)) || 0
      if (cloud?.online) await w.pull()
      w.saved.value = true
      w.book.doc.on('update', (update: Uint8Array, origin: unknown) => {
        if (origin === REMOTE || !w.canWrite) return
        if (w.updates.length && update.byteLength > 1_000_000) void w.flush()
        w.updates.push(update)
        w.saved.value = false
        if (update.byteLength > 1_000_000) {
          void w.flush()
          return
        }
        if (!w.dirty) {
          w.dirty = true
          window.setTimeout(() => void w.flush(), 250)
        }
      })
      w.channel.onmessage = (event) => w.receive(event.data)
      w.awareness.on('update', (_: unknown, origin: unknown) => {
        if (origin !== 'remote') w.awarenessChanged = true
      })
      w.timers.push(window.setInterval(() => void w.presence().catch(w.onError), 600))
      document.addEventListener('visibilitychange', w.onHide)
      window.addEventListener('pagehide', w.onHide)
      window.addEventListener('beforeunload', w.guard)
      if (!cloud && !rows.length) {
        seed(w.book)
        await w.flush()
      }
      if (cloud) {
        w.connect()
        w.timers.push(
          window.setInterval(() => {
            if (w.pending.value) void w.sync().catch(w.onError)
          }, 10000),
        )
      }
      return w
    } catch (e) {
      w.stop()
      throw e
    }
  }
  private onHide = () => {
    void this.flush()
    if (this.cloud && document.hidden) void this.sync().catch(this.onError)
  }
  private guard = (e: BeforeUnloadEvent) => {
    if (!this.saved.value) {
      e.preventDefault()
      e.returnValue = true
    }
  }
  private onError = (e: unknown) => {
    this.error.value = e instanceof Error ? e.message : '同步出错'
  }
  private connect() {
    if (this.stopped || !this.cloud) return
    const u = new URL('/api/socket', location.href)
    u.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
    u.searchParams.set('device', this.cloud.dev.id)
    u.searchParams.set('epoch', this.epoch)
    const s = (this.socket = new WebSocket(u))
    s.onopen = () => {
      this.connected.value = true
      this.awarenessChanged = true
      void this.sync().catch(this.onError)
    }
    s.onmessage = (e) => this.receive(JSON.parse(e.data))
    s.onclose = (e) => {
      this.connected.value = false
      if (e.code === 4003 || e.code === 4001) {
        this.error.value = '授权有变，请导出未同步内容并刷新'
        return
      }
      if (!this.stopped) this.timers.push(window.setTimeout(() => this.connect(), 5000))
    }
  }
  private broadcast(t: string, data: string) {
    if (this.stopped) return
    this.channel.postMessage({ t, data })
    // Durable batches already reach everyone. Only relay typing to active co-editors.
    if (
      t === 'live' &&
      ![...this.awareness.getStates()].some(
        ([id, state]) =>
          id !== this.awareness.clientID && state.page === this.awareness.getLocalState()?.page,
      )
    )
      return
    if (this.socket?.readyState === 1 && data.length < 240000 && this.socket.bufferedAmount < 1000000)
      this.socket.send(JSON.stringify({ t, data }))
  }
  private async presence() {
    if (!this.awarenessChanged || this.stopped) return
    this.awarenessChanged = false
    const bytes = encodeAwarenessUpdate(this.awareness, [this.awareness.clientID])
    this.broadcast('presence', await seal(this.key, 'presence:' + this.epoch, bytes))
  }
  private receive(msg: { t: string; data: string; id: string; seq: number }) {
    this.incoming = this.incoming
      .then(async () => {
        if (this.stopped) return
        if (msg.t === 'hello') {
          this.awarenessChanged = true
          return
        }
        if (msg.t === 'pull') {
          if (msg.seq <= this.cursor) return
          if (!msg.data || msg.seq !== this.cursor + 1) await this.pull()
          else await this.apply(msg)
        } else if (msg.t === 'presence') {
          applyAwarenessUpdate(
            this.awareness,
            await open(this.key, 'presence:' + this.epoch, msg.data),
            'remote',
          )
        } else if (msg.t === 'live') {
          Y.applyUpdate(this.book.doc, await open(this.key, 'log:' + this.epoch, msg.data), REMOTE)
        }
      })
      .catch(this.onError)
  }
  private async apply(r: Packet) {
    if (r.seq <= this.cursor) return
    const update = await open(this.key, 'log:' + this.epoch, r.data)
    Y.applyUpdate(this.book.doc, update, REMOTE)
    await save(this.scope, { id: 'remote-' + r.seq, data: r.data, pending: false })
    this.cursor = r.seq
    await setPref('cursor:' + this.scope, this.cursor)
  }
  private async pull() {
    if (!this.cloud) return
    for (;;) {
      const res = await this.cloud.changes(this.cursor)
      for (const entry of res.entries) await this.apply(entry)
      if (!res.more) return
    }
  }
  flush() {
    this.dirty = false
    if (!this.updates.length) return this.localQueue
    const batch = this.updates.splice(0)
    this.saving++
    this.localQueue = this.localQueue
      .then(async () => {
        const data = await seal(this.key, 'log:' + this.epoch, Y.mergeUpdates(batch))
        await save(this.scope, { id: uuid(), data, pending: !!this.cloud })
        if (this.cloud) this.pending.value = true
        this.broadcast('live', data)
        if (++this.persisted >= 160) {
          this.persisted = 0
          await this.compact().catch(this.onError)
        }
      })
      .catch((e) => {
        this.updates.unshift(...batch)
        this.saved.value = false
        this.onError(e)
      })
      .finally(() => {
        this.saving--
        this.saved.value = !this.updates.length && !this.saving
      })
    return this.localQueue
  }
  private async compact() {
    const old = (await records(this.scope)).filter((e) => !e.pending)
    if (old.length < 100) return
    const all = await this.merge(old)
    await replace(
      this.scope,
      old.map((r) => r.id),
      { id: uuid(), data: all, pending: false },
    )
  }
  private async merge(rows: RecordData[]) {
    const parts: Uint8Array[] = []
    for (const row of rows) parts.push(await open(this.key, 'log:' + this.epoch, row.data))
    return seal(this.key, 'log:' + this.epoch, Y.mergeUpdates(parts))
  }
  async sync() {
    await this.flush()
    if (!this.saved.value && this.error.value) throw Error('本地保存异常，请勿关闭此页，先导出备份')
    if (!this.cloud) return
    if (!this.pushing) {
      const task = navigator.locks
        ? navigator.locks.request('foldmark-push-' + this.scope, () => this.push())
        : this.push()
      this.pushing = Promise.resolve(task).finally(() => {
        this.pushing = undefined
      })
    }
    await this.pushing
  }
  private async push() {
    const q = (await records(this.scope)).filter((r) => r.pending)
    if (q.length && this.canWrite) {
      while (q.length) {
        const chunk: RecordData[] = []
        let size = 0
        while (q.length && (!size || size + q[0].data.length < 5_600_000)) {
          const entry = q.shift()!
          size += entry.data.length
          chunk.push(entry)
        }
        const data = chunk.length === 1 ? chunk[0].data : await this.merge(chunk)
        if (data.length > 7000000) throw Error('单次云端更新过大，请导出备份后分批导入')
        // Give retries the same id and bytes, even if the HTTP response was lost.
        const id = chunk.length === 1 ? chunk[0].id : uuid()
        if (chunk.length > 1)
          await replace(
            this.scope,
            chunk.map((r) => r.id),
            { id, data, pending: true },
          )
        await this.cloud!.post('update', { id, data })
        await save(this.scope, { id, data, pending: false })
      }
    }
    this.pending.value = (await records(this.scope)).some((r) => r.pending)
    this.incoming = this.incoming.then(() => this.pull())
    try {
      await this.incoming
      this.error.value = ''
    } catch (e) {
      this.incoming = Promise.resolve()
      throw e
    }
  }
  async history(id: string) {
    const list = await records(this.scope + ':' + id, 'history')
    const entries = []
    for (const r of list.reverse()) {
      const data = await open(this.key, 'history:' + id, r.data)
      entries.push({ at: Number(r.id), body: new TextDecoder().decode(data) })
    }
    return entries
  }
  async snapshot(id: string, body: string) {
    if (!this.canWrite || !body) return
    const scope = this.scope + ':' + id
    const list = await this.history(id)
    if (list[0]?.body === body) return
    const data = await seal(this.key, 'history:' + id, new TextEncoder().encode(body))
    await replace(
      scope,
      list.slice(19).map((r) => String(r.at)),
      { id: String(Date.now()), data, pending: false },
      'history',
    )
  }
  stop() {
    this.stopped = true
    for (const t of this.timers) window.clearInterval(t)
    window.removeEventListener('pagehide', this.onHide)
    window.removeEventListener('beforeunload', this.guard)
    document.removeEventListener('visibilitychange', this.onHide)
    this.channel.close()
    this.socket?.close()
    this.awareness.destroy()
    this.book.destroy()
  }
}
