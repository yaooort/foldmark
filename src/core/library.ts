import { t } from '../i18n'
import * as Y from 'yjs'
import { Book, type Draft, type Page, isolate, uuid } from './book'
import { newKey, newVault, open, seal, unlockVault, unwrap, wrap } from './crypto'
import type { Cloud, Member, Packet } from './cloud'

export const settingsId = '@settings'
export type PageRole = 'viewer' | 'editor' | 'owner'
export interface Grant {
  device: string
  role: 'viewer' | 'editor'
  wrapped: string
}
export type Access = Pick<Grant, 'device' | 'role'> & { page: string }
export interface Snapshot {
  page: string
  version: string
  backup: string
  data: string
  grants: Grant[]
  head?: number
}
export interface PageTicket {
  page: string
  version: string
  wrapped: string
  role: PageRole
  head: number
}
export interface PagePacket extends Packet {
  page: string
  version: string
  backup?: string
}
export const context = (epoch: string, page: string, version: string) =>
  epoch + ':' + page + ':' + version

// This directory only projects the documents available on this device. Its own Y.Doc
// stores the owner's workspace settings and never contains a shared page index.
export class Directory extends Book {
  private readonly books = new Map<string, Book>()
  private changed = () => {}
  constructor(private readonly created?: (id: string, book: Book) => void) {
    super()
  }
  override observe(fn: () => void) {
    this.changed = fn
    this.settings.observe(fn)
  }
  attach(id: string, book: Book) {
    if (id === settingsId || this.books.has(id)) throw Error('重复页面')
    this.books.set(id, book)
    book.pages.observeDeep(() => this.changed())
    this.changed()
  }
  detach(id: string) {
    const old = this.books.get(id)
    this.books.delete(id)
    old?.destroy()
    this.changed()
  }
  override forPage(id: string) {
    const book = this.books.get(id)
    if (!book) throw Error('页面不存在或无权查看')
    return book
  }
  override get(id: string) {
    const entry = this.books.get(id)?.get(id)
    return entry?.id === id ? entry : undefined
  }
  override all() {
    return [...this.books.keys()]
      .map((id) => this.get(id))
      .filter((p): p is Page => !!p)
      .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id))
  }
  override create(d: Draft) {
    const book = new Book()
    const id = book.create(d)
    this.attach(id, book)
    this.created?.(id, book)
    return id
  }
  override importBook(source: Book) {
    const docs = source.all().map((p) => ({ id: p.id, book: isolate(source, p.id) }))
    if (docs.some((p) => this.books.has(p.id))) throw Error('页面已存在')
    for (const d of docs) {
      this.attach(d.id, d.book)
      this.created?.(d.id, d.book)
    }
  }
  override update(id: string, patch: Partial<Omit<Page, 'id'>>) {
    this.forPage(id).update(id, patch)
  }
  override fragment(id: string) {
    return this.forPage(id).fragment(id)
  }
  override setBody(id: string, text: string) {
    this.forPage(id).setBody(id, text)
  }
  override destroy() {
    for (const book of this.books.values()) book.destroy()
    this.books.clear()
    super.destroy()
  }
}

export async function encryptPage(
  epoch: string,
  pub: string,
  page: string,
  book: Book,
  users: Access[],
  members: Member[],
  head?: number,
) {
  const key = await newKey(),
    version = uuid()
  const data = await seal(key, 'log:' + context(epoch, page, version), Y.encodeStateAsUpdate(book.doc))
  if (data.length > 7_000_000) throw Error('此页面超过单页加密快照上限，请先拆分附件')
  const backup = await wrap(key, pub)
  const grants: Grant[] = []
  for (const { device, role } of users) {
    const member = members.find((m) => m.id === device)
    if (!member || member.role === 'pending' || member.role === 'owner')
      throw Error('成员有变，请刷新设备列表')
    grants.push({ device, role, wrapped: await wrap(key, member.pub, device) })
  }
  const snapshot: Snapshot = { page, version, data, backup, grants, head }
  return { snapshot, key }
}

// Fresh recovery material is mandatory: an old team key may be known to every legacy member.
export async function installLibrary(
  cloud: Cloud,
  source: Book,
  cursor: number,
  owners: Member[],
  remove?: string,
  heads?: Map<string, number>,
  permissions: Access[] = [],
) {
  const next = uuid(),
    root = await newKey()
  const { pub, locked } = await newVault(root, next)
  const keys: Record<string, string> = {}
  for (const m of owners)
    if (m.role === 'owner' && m.id !== remove) keys[m.id] = await wrap(root, m.pub, m.id)
  if (!keys[cloud.dev.id]) throw Error('请使用已授权的管理员设备')
  const meta = new Book()
  meta.settings.set('name', source.settings.get('name') || t('teamWorkspace'))
  const pages = [
    (await encryptPage(next, pub, settingsId, meta, [], [], heads?.get(settingsId))).snapshot,
  ]
  meta.destroy()
  for (const p of source.all()) {
    const one = isolate(source, p.id)
    try {
      pages.push(
        (
          await encryptPage(
            next,
            pub,
            p.id,
            one,
            permissions.filter((g) => g.page === p.id),
            owners,
            heads?.get(p.id),
          )
        ).snapshot,
      )
    } finally {
      one.destroy()
    }
  }
  const payload = { next, pub, locked, keys, cursor, pages, remove }
  if (JSON.stringify(payload).length > 31_000_000)
    throw Error('工作空间过大，暂不能整体换钥。原始数据未改动。')
  await cloud.post('library', payload)
}

export async function recoverPages(root: CryptoKey, epoch: string, entries: PagePacket[]) {
  const sorted = entries
    .sort((a, b) => a.seq - b.seq)
    .filter((p, i, all) => !i || p.seq !== all[i - 1].seq)
  if (sorted[0]?.page !== '@vault' || sorted.some((p, i) => p.seq !== sorted[0].seq + i))
    throw Error('归档不完整，缺少密钥包或更新')
  const vault = await unlockVault(root, epoch, sorted[0].data)
  const result = new Directory()
  const latest = new Map<string, PagePacket>()
  for (const p of sorted.slice(1)) if (p.backup) latest.set(p.page, p)
  const keys = new Map<string, CryptoKey>()
  for (const row of sorted.slice(1)) {
    const first = latest.get(row.page)
    if (!first) throw Error('缺少页面密钥包')
    if (row.seq < first.seq) continue
    if (row.version !== first.version) throw Error('页面密钥版本不一致')
    if (!keys.has(row.page)) {
      keys.set(row.page, await unwrap(first.backup!, vault))
      if (row.page !== settingsId) result.attach(row.page, new Book())
    }
    const book = row.page === settingsId ? result : result.forPage(row.page)
    const update = await open(
      keys.get(row.page)!,
      'log:' + context(epoch, row.page, row.version),
      row.data,
    )
    Y.applyUpdate(book.doc, update)
  }
  if (!keys.has(settingsId) || result.all().length !== keys.size - 1) throw Error('归档缺少页面快照')
  return result
}
