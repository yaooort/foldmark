import { t } from '../i18n'
import { device, getOrCreate, pref, setPref } from './storage'
import { newDevice, newKey, wrap, unwrap, seal, open, importKey } from './crypto'
import { uuid, Book, seed } from './book'
import * as Y from 'yjs'
import { strFromU8 } from 'fflate'
import { unpack } from './transfer'
import { installLibrary, recoverPages, type PagePacket, type Access, type PageTicket } from './library'

export interface Account {
  uid: string
  login: string
  owner: boolean
  exp: number
}
export type Role = 'pending' | 'viewer' | 'editor' | 'owner'
export interface Member {
  id: string
  uid: string
  login: string
  pub: string
  role: Role
}
export interface Status {
  permissions: Access[]
  versions: Record<string, string>
  cursor: number
  members: Member[]
  invitations: { uid: string; login: string; exp: number }[]
  archived: string
  error: string
  github: boolean
}
type Enrollment = {
  epoch: string
  role: Role
  wrapped: string
  library?: { pub: string; locked?: string }
}
export interface Session {
  google?: boolean
  codes?: boolean
  oauth?: boolean
  mode: 'local' | 'cloud'
  user?: Account
  github?: boolean
}
export interface Packet {
  id: string
  data: string
  seq: number
}
export async function api<T>(path: string, body?: unknown, deviceId = ''): Promise<T> {
  const res = await fetch('/api/' + path, {
    method: body ? 'POST' : 'GET',
    headers: { 'X-Device': deviceId, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    cache: 'no-store',
    signal: AbortSignal.timeout(30000),
  })
  if (!res.headers.get('content-type')?.includes('json')) {
    if (path === 'session' && import.meta.env.DEV) return { mode: 'local' } as T
    throw Error('协作服务暂不可用')
  }
  const data = await res.json()
  if (!res.ok) throw Error(data.error || '操作失败')
  return data as T
}

// A network failure must not accidentally direct team edits to a personal notebook.
export async function startupSession(
  team: boolean,
  hasInvitation: boolean,
): Promise<{ session: Session; offline: boolean }> {
  try {
    const session = await api<Session>('session')
    if (session.mode !== 'local' && session.mode !== 'cloud') throw Error('工作空间类型未知')
    return { session, offline: false }
  } catch {
    if (!team) return { session: { mode: 'local' }, offline: true }
    const cached = await pref('user')
    if (!hasInvitation && cached?.exp > Date.now()) {
      const enrollment: Enrollment | undefined = await pref('member:' + cached.uid)
      if ((enrollment?.wrapped || enrollment?.library) && enrollment.role !== 'pending') {
        return { session: { mode: 'cloud', user: cached }, offline: true }
      }
    }
    throw Error('暂时无法连接团队空间，请检查网络后重试。')
  }
}

export class Cloud {
  library?: Enrollment['library']
  key!: CryptoKey
  epoch = ''
  role: Role = 'pending'
  online = true
  constructor(
    readonly user: Account,
    readonly dev: Awaited<ReturnType<typeof device>>,
  ) {}
  static async register(user: Account, offline = false) {
    const key = 'member:' + user.uid
    const dev = await getOrCreate('device:' + user.uid, newDevice)
    const c = new Cloud(user, dev)
    const info: Enrollment = offline ? await pref(key) : await api('register', { pub: dev.pub }, dev.id)
    if (!info) throw Error('请先联网完成设备授权')
    if (!offline) await setPref(key, info)
    c.role = info.role
    c.library = info.library
    c.epoch = info.epoch
    c.online = !offline
    if (info.wrapped) c.key = await unwrap(info.wrapped, dev.secret)
    return c
  }
  async init() {
    const b = new Book()
    seed(b)
    b.settings.set('name', t('teamWorkspace'))
    try {
      await installLibrary(this, b, 0, [
        {
          id: this.dev.id,
          pub: this.dev.pub,
          uid: this.user.uid,
          login: this.user.login,
          role: 'owner',
        },
      ])
    } finally {
      b.destroy()
    }
  }
  pages() {
    return api<{ pages: PageTicket[] }>('pages?epoch=' + this.epoch, undefined, this.dev.id)
  }
  status() {
    return api<Status>('status?epoch=' + this.epoch, undefined, this.dev.id)
  }
  post<T>(path: string, body: object) {
    return api<T>(path, { ...body, epoch: this.epoch }, this.dev.id)
  }
  changes(since: number) {
    return api<{ entries: Packet[]; more: boolean }>(
      'changes?epoch=' + this.epoch + '&since=' + since,
      undefined,
      this.dev.id,
    )
  }
  async approve(m: Member, role: 'editor' | 'viewer') {
    const wrapped = !this.library || m.uid === this.user.uid ? await wrap(this.key, m.pub, m.id) : ''
    await this.post('approve', { id: m.id, role, wrapped })
  }
  async revoke(id: string, members: Member[], doc: Y.Doc, cursor: number) {
    if (members.find((m) => m.id === id)?.role === 'pending') {
      await this.post('revoke', { id })
      return
    }
    const key = await newKey(),
      next = uuid(),
      keys: Record<string, string> = {}
    for (const m of members)
      if (m.id !== id && m.role !== 'pending') keys[m.id] = await wrap(key, m.pub, m.id)
    const snapshot = await seal(key, 'log:' + next, Y.encodeStateAsUpdate(doc))
    if (snapshot.length > 7_000_000)
      throw Error('更换密钥的快照超出单个批次容量，请先导出并拆分工作空间')
    await this.post('revoke', { id, next, keys, cursor, snapshot })
  }
}

// A GitHub Download ZIP can be decrypted offline. Never submit a recovery key to the Worker.
export async function recoverArchive(file: File, code: string) {
  const [epoch, secret] = code.trim().split('.')
  if (!epoch || !secret) throw Error('恢复码格式不正确')
  const key = await importKey(secret)
  const files = unpack(new Uint8Array(await file.arrayBuffer()))
  const entries: Packet[] = []
  const pages: PagePacket[] = []
  for (const [path, raw] of files) {
    if (!path.endsWith('.enc') || !path.includes('/' + epoch + '/')) continue
    const pack = JSON.parse(strFromU8(raw))
    if (pack.v === 1) entries.push(...pack.entries)
    if (pack.v === 2) pages.push(...pack.entries)
  }
  if (pages.length) return recoverPages(key, epoch, pages)
  if (!entries.length) throw Error('此备份中没有与恢复码匹配的版本')
  const recovered = new Book()
  let last = 0
  for (const packet of entries.sort((a, b) => a.seq - b.seq)) {
    if (packet.seq === last) continue
    if (last && packet.seq !== last + 1) throw Error('备份不完整，请重新下载')
    Y.applyUpdate(recovered.doc, await open(key, 'log:' + epoch, packet.data))
    last = packet.seq
  }
  if (!recovered.pages.size) throw Error('没有可恢复的文档')
  return recovered
}
