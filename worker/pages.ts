import { fail, json } from './auth'

export const validId = (s: string) => typeof s === 'string' && /^[a-zA-Z0-9-]{16,80}$/.test(s)
export const cipher = (s: string, limit = 7_000_000) =>
  typeof s === 'string' && s.length >= 40 && s.length <= limit && !/[^A-Za-z0-9+/=]/.test(s)
type Grant = { device: string; role: 'editor' | 'viewer'; wrapped: string }
type Snapshot = {
  page: string
  version: string
  data: string
  backup: string
  grants: Grant[]
  head?: number
}
type Device = { id: string; role: string }
type Page = { page: string; version: string; head: number; backup: string }
type Access = { version: string; role: string }
const conflict = () => fail('页面或权限已更新，请同步后重试', 409)
const forbidden = () => fail('没有此页面的权限', 403)
const chunkSize = 1_500_000

// Only opaque IDs, device grants and encrypted payloads enter the object.
// Each new key version starts a new log. No grant exposes an earlier version.
export class PageStore {
  constructor(
    private storage: DurableObjectStorage,
    private sql = storage.sql,
  ) {
    sql.exec(
      'CREATE TABLE IF NOT EXISTS documents(page TEXT PRIMARY KEY,version TEXT UNIQUE,head INTEGER,backup TEXT)',
    )
    sql.exec(
      'CREATE TABLE IF NOT EXISTS grants(page TEXT,device TEXT,role TEXT,wrapped TEXT,PRIMARY KEY(page,device))',
    )
    sql.exec(
      'CREATE TABLE IF NOT EXISTS page_log(seq INTEGER PRIMARY KEY,page TEXT,version TEXT,backup TEXT)',
    )
    sql.exec('CREATE INDEX IF NOT EXISTS page_version ON page_log(page,version,seq)')
    sql.exec(
      'CREATE TABLE IF NOT EXISTS page_chunks(seq INTEGER,part INTEGER,data TEXT,PRIMARY KEY(seq,part))',
    )
  }
  private doc(page: string) {
    return this.sql.exec<Page>('SELECT * FROM documents WHERE page=?', page).toArray()[0]
  }
  access(device: Device, page: string): Access | undefined {
    if (typeof page !== 'string') return
    if (device.role === 'owner') {
      const doc = this.doc(page)
      if (doc) return { version: doc.version, role: 'owner' }
      return
    }
    return this.sql
      .exec<Access>(
        'SELECT d.version,g.role FROM documents d JOIN grants g USING(page) WHERE d.page=? AND g.device=?',
        page,
        device.id,
      )
      .toArray()[0]
  }
  can(device: Device, page: string, version: string, write = false) {
    const access = this.access(device, page)
    return !!access && access.version === version && (!write || access.role !== 'viewer')
  }
  list(device: Device) {
    const docs =
      device.role === 'owner'
        ? this.sql.exec("SELECT page,version,head,'owner' role,backup wrapped FROM documents")
        : this.sql.exec(
            'SELECT d.page,d.version,d.head,g.role,g.wrapped FROM documents d JOIN grants g USING(page) WHERE g.device=?',
            device.id,
          )
    return json({ pages: docs.toArray() })
  }
  permissions() {
    return this.sql.exec('SELECT page,device,role FROM grants').toArray()
  }
  // Large encrypted attachments must not overflow a single SQLite row.
  payload(seq: number, data: string) {
    if (data) return data
    return this.sql
      .exec<{ data: string }>('SELECT data FROM page_chunks WHERE seq=? ORDER BY part', seq)
      .toArray()
      .map((p) => p.data)
      .join('')
  }
  private append(
    epoch: string,
    id: string,
    page: string,
    version: string,
    data: string,
    backup: string | null = null,
  ) {
    const { seq } = this.sql
      .exec<{ seq: number }>(
        'INSERT INTO changes(id,epoch,data) VALUES(?,?,?) RETURNING seq',
        id,
        epoch,
        data.length > chunkSize ? '' : data,
      )
      .one()
    if (data.length > chunkSize)
      for (let i = 0; i < data.length; i += chunkSize)
        this.sql.exec('INSERT INTO page_chunks VALUES(?,?,?)', seq, i, data.slice(i, i + chunkSize))
    this.sql.exec('INSERT INTO page_log VALUES(?,?,?,?)', seq, page, version, backup)
    return seq
  }
  private valid(s: Snapshot) {
    if (
      !s ||
      typeof s.page !== 'string' ||
      !(s.page === '@settings' || /^[a-zA-Z0-9-]{1,80}$/.test(s.page)) ||
      !validId(s.version) ||
      !cipher(s.data) ||
      !cipher(s.backup, 1024) ||
      !Array.isArray(s.grants) ||
      (s.page === '@settings' && s.grants.length)
    )
      return false
    const devices = new Set<string>()
    for (const g of s.grants) {
      if (
        !g ||
        !['editor', 'viewer'].includes(g.role) ||
        !cipher(g.wrapped, 1024) ||
        typeof g.device !== 'string' ||
        devices.has(g.device) ||
        !this.sql
          .exec("SELECT 1 FROM devices WHERE id=? AND role IN ('viewer','editor')", g.device)
          .toArray().length
      )
        return false
      devices.add(g.device)
    }
    return true
  }
  private snapshot(epoch: string, s: Snapshot) {
    const head = this.append(epoch, crypto.randomUUID(), s.page, s.version, s.data, s.backup)
    this.sql.exec(
      'INSERT INTO documents VALUES(?,?,?,?) ON CONFLICT(page) DO UPDATE SET version=excluded.version,head=excluded.head,backup=excluded.backup',
      s.page,
      s.version,
      head,
      s.backup,
    )
    this.sql.exec('DELETE FROM grants WHERE page=?', s.page)
    for (const g of s.grants)
      this.sql.exec('INSERT INTO grants VALUES(?,?,?,?)', s.page, g.device, g.role, g.wrapped)
  }
  // Used for first installation, conversion of a legacy book and removal of another owner device.
  install(
    old: string,
    me: string,
    b: {
      next: string
      pub: string
      locked: string
      cursor: number
      keys: Record<string, string>
      pages: Snapshot[]
      remove?: string
    },
    upgrading: boolean,
  ) {
    if (
      !validId(b.next) ||
      b.next === old ||
      !cipher(b.pub, 1024) ||
      !cipher(b.locked, 10000) ||
      !b.keys ||
      !Array.isArray(b.pages) ||
      !b.pages.length ||
      !b.pages.some((p) => p.page === '@settings') ||
      new Set(b.pages.map((p) => p.page)).size !== b.pages.length ||
      !b.pages.every((p) => this.valid(p))
    )
      return fail('文档密钥包不完整')
    const latest = this.sql.exec<{ n: number }>('SELECT COALESCE(MAX(seq),0) n FROM changes').one().n
    if (latest !== b.cursor) return conflict()
    const owners = old
      ? this.sql.exec<{ id: string }>("SELECT id FROM devices WHERE role='owner'").toArray()
      : [{ id: me }]
    if (upgrading) {
      if (!b.remove || b.remove === me || !owners.some((d) => d.id === b.remove)) return forbidden()
      const docs = this.sql.exec<Page>('SELECT * FROM documents').toArray()
      const byId = new Map(b.pages.map((p) => [p.page, p]))
      if (
        docs.length !== byId.size ||
        docs.some((p) => byId.get(p.page)?.head !== p.head || byId.get(p.page)?.version === p.version)
      )
        return conflict()
    } else if (b.remove || b.pages.some((p) => p.grants.length)) return forbidden()
    if (owners.some((d) => d.id !== b.remove && !cipher(b.keys[d.id], 1024))) return conflict()
    this.storage.transactionSync(() => {
      if (b.remove) this.sql.exec('DELETE FROM devices WHERE id=?', b.remove)
      this.sql.exec("UPDATE devices SET wrapped='' WHERE role<>'owner'")
      for (const owner of owners)
        if (owner.id !== b.remove)
          this.sql.exec(
            "UPDATE devices SET role='owner',wrapped=? WHERE id=?",
            b.keys[owner.id],
            owner.id,
          )
      for (const [k, v] of [
        ['epoch', b.next],
        ['vault', b.locked],
        ['vaultPub', b.pub],
      ])
        this.sql.exec('INSERT OR REPLACE INTO meta VALUES(?,?)', k, v)
      this.append(b.next, crypto.randomUUID(), '@vault', b.next, b.locked, b.pub)
      for (const s of b.pages) this.snapshot(b.next, s)
    })
    return json({ ok: true })
  }
  create(epoch: string, device: Device, pages: Snapshot[]) {
    if (device.role === 'viewer' || !Array.isArray(pages) || !pages.length || pages.length > 100)
      return forbidden()
    if (new Set(pages.map((p) => p.page)).size !== pages.length) return conflict()
    const pending: Snapshot[] = []
    for (const s of pages) {
      if (!this.valid(s) || !validId(s.page)) return fail('新文档格式有误')
      if (
        device.role === 'owner'
          ? s.grants.length > 0
          : s.grants.length !== 1 || s.grants[0].device !== device.id || s.grants[0].role !== 'editor'
      )
        return forbidden()
      const doc = this.doc(s.page)
      if (!doc) pending.push(s)
      else if (
        doc.version !== s.version ||
        doc.backup !== s.backup ||
        !this.can(device, s.page, s.version, true)
      )
        return conflict()
    }
    this.storage.transactionSync(() => {
      for (const s of pending) this.snapshot(epoch, s)
    })
    return json({ ok: true })
  }
  change(epoch: string, docs: Snapshot[], remove?: string) {
    if (
      !Array.isArray(docs) ||
      (!docs.length && !remove) ||
      new Set(docs.map((p) => p.page)).size !== docs.length
    )
      return conflict()
    if (remove) {
      const member = this.sql
        .exec<{ role: string }>('SELECT role FROM devices WHERE id=?', remove)
        .toArray()[0]
      if (!member || member.role === 'owner') return forbidden()
      const affected = this.sql
        .exec<{ page: string }>('SELECT page FROM grants WHERE device=?', remove)
        .toArray()
      if (affected.length !== docs.length || affected.some((g) => !docs.some((p) => p.page === g.page)))
        return conflict()
    }
    for (const s of docs) {
      const old = this.doc(s.page)
      if (
        !old ||
        old.head !== s.head ||
        old.version === s.version ||
        s.page === '@settings' ||
        !this.valid(s) ||
        s.backup === old.backup ||
        s.grants.some((g) => g.device === remove)
      )
        return conflict()
    }
    this.storage.transactionSync(() => {
      for (const s of docs) this.snapshot(epoch, s)
      if (remove) this.sql.exec('DELETE FROM devices WHERE id=?', remove)
    })
    return json({ ok: true })
  }
  edit(epoch: string, device: Device, b: { page: string; version: string; id: string; data: string }) {
    if (!this.can(device, b.page, b.version, true)) return forbidden()
    if (!validId(b.id) || !cipher(b.data)) return fail('文档更新无效')
    const prior = this.sql
      .exec<{ seq: number; page: string; version: string; data: string }>(
        'SELECT c.seq,l.page,l.version,c.data FROM changes c JOIN page_log l USING(seq) WHERE c.id=?',
        b.id,
      )
      .toArray()[0]
    if (prior)
      return prior.page === b.page &&
        prior.version === b.version &&
        this.payload(prior.seq, prior.data) === b.data
        ? json({ seq: prior.seq })
        : conflict()
    const seq = this.storage.transactionSync(() => {
      const seq = this.append(epoch, b.id, b.page, b.version, b.data)
      this.sql.exec('UPDATE documents SET head=? WHERE page=?', seq, b.page)
      return seq
    })
    return json({ seq })
  }
  read(device: Device, queries: { page: string; version: string; since: number }[]) {
    if (!Array.isArray(queries) || !queries.length || queries.length > 100) return fail('页面请求无效')
    const entries: Record<string, SqlStorageValue>[] = []
    let size = 0
    for (const q of queries) {
      if (!this.can(device, q.page, q.version) || !Number.isSafeInteger(q.since)) return forbidden()
      for (const row of this.sql.exec(
        'SELECT c.seq,c.id,c.data,l.page,l.version FROM page_log l JOIN changes c USING(seq) WHERE l.page=? AND l.version=? AND l.seq>? ORDER BY l.seq LIMIT 250',
        q.page,
        q.version,
        q.since,
      )) {
        row.data = this.payload(Number(row.seq), String(row.data))
        if (entries.length && (entries.length >= 250 || size + String(row.data).length > 4000000))
          return json({ entries })
        entries.push(row)
        size += String(row.data).length
      }
    }
    return json({ entries })
  }
}
