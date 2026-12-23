import { DurableObject } from 'cloudflare:workers'
import {
  access,
  invitation,
  googleEnabled,
  sign,
  workspace,
  fingerprint,
  configured,
  fail,
  identity,
  json,
  logout,
  oauth,
  type Env,
  type Identity,
} from './auth'
import { archive, archiveEnabled, type Packet } from './archive'
import { PageStore, validId, cipher } from './pages'
interface Member extends Record<string, string> {
  id: string
  uid: string
  login: string
  pub: string
  role: string
  wrapped: string
}
interface Session extends Identity {
  id: string
  role: string
  epoch: string
}
const pathOf = (req: Request) => new URL(req.url).pathname.slice(5)
export default {
  async fetch(request: Request, env: Env) {
    try {
      const url = new URL(request.url)
      if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request)
      if (!configured(env))
        return pathOf(request) === 'session' ? json({ mode: 'local' }) : fail('未配置云端协作', 503)
      if (request.method !== 'GET' || request.headers.has('Upgrade')) {
        if (request.headers.get('Origin') !== url.origin) return fail('来源不符', 403)
      }
      if (pathOf(request) === 'access' && request.method === 'POST') return await access(request, env)
      if (googleEnabled(env) && ['google/login', 'google/callback'].includes(pathOf(request)))
        return await oauth(request, env, url)
      if (env.OAUTH_ID && env.OAUTH_SECRET && ['login', 'callback'].includes(pathOf(request)))
        return await oauth(request, env, url)
      if (pathOf(request) === 'logout' && request.method === 'POST') return logout()
      const user = await identity(request, env)
      if (pathOf(request) === 'session')
        return json({
          mode: 'cloud',
          codes: true,
          inviteOnly: true,
          google: googleEnabled(env),
          oauth: !!env.OAUTH_ID && !!env.OAUTH_SECRET,
          user: user ? { ...user, owner: user.uid === env.OWNER_ID } : null,
          github: archiveEnabled(env),
        })
      if (!user) return fail('登录已过期', 401)
      const headers = new Headers(request.headers)
      headers.delete('Cookie')
      headers.set('X-Client', encodeURIComponent(JSON.stringify(user)))
      const room = workspace(env)
      return await room.fetch(new Request(request, { headers }))
    } catch {
      return fail('服务暂时不可用，请重试', 503)
    }
  },
} satisfies ExportedHandler<Env>

export class Workspace extends DurableObject<Env> {
  private sql = this.ctx.storage.sql
  private pages = new PageStore(this.ctx.storage)
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    this.sql.exec(
      'CREATE TABLE IF NOT EXISTS devices(id TEXT PRIMARY KEY, uid TEXT, login TEXT, pub TEXT, role TEXT, wrapped TEXT)',
    )
    this.sql.exec(
      'CREATE TABLE IF NOT EXISTS changes(seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT UNIQUE, epoch TEXT, data TEXT)',
    )
    this.sql.exec('CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY, v TEXT)')
    this.sql.exec(
      'CREATE TABLE IF NOT EXISTS invitations(uid TEXT PRIMARY KEY, login TEXT, exp INTEGER, claimed INTEGER DEFAULT 0)',
    )
  }
  // RPC only, after the Worker has verified the signed invitation. Concurrent claims cannot both win.
  async redeem(uid: string) {
    return (
      this.sql
        .exec(
          'UPDATE invitations SET claimed=1 WHERE uid=? AND claimed=0 AND exp>? RETURNING uid',
          uid,
          Date.now(),
        )
        .toArray().length === 1
    )
  }
  private get(k: string) {
    return this.sql.exec<{ v: string }>('SELECT v FROM meta WHERE k=?', k).toArray()[0]?.v || ''
  }
  private put(k: string, v: string) {
    this.sql.exec('INSERT OR REPLACE INTO meta VALUES(?,?)', k, v)
  }
  private member(id: string) {
    return this.sql.exec<Member>('SELECT * FROM devices WHERE id=?', id).toArray()[0]
  }
  private broadcast(message: string, except?: WebSocket, page?: string, version?: string) {
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === except) continue
      try {
        const user = ws.deserializeAttachment() as Session
        if (user.exp < Date.now()) ws.close(4001, 'expired')
        else if (
          !page ||
          (version && user.epoch === this.get('epoch') && this.pages.can(user, page, version))
        )
          ws.send(message)
      } catch {
        /* connection closed */
      }
    }
  }
  private read(after: number, epoch?: string) {
    const query =
      'SELECT c.seq,c.id,c.epoch,c.data,l.page,l.version,l.backup FROM changes c LEFT JOIN page_log l USING(seq) WHERE c.seq>? ' +
      (epoch ? 'AND epoch=? ' : '') +
      'ORDER BY c.seq LIMIT 250'
    const rows: Packet[] = []
    let size = 0
    for (const row of this.sql.exec(query, ...(epoch ? [after, epoch] : [after]))) {
      if (row.page) row.data = this.pages.payload(Number(row.seq), String(row.data))
      if (rows.length && size + String(row.data).length > 4_000_000) break
      size += String(row.data).length
      const packet = row as unknown as Packet
      rows.push(
        packet.page
          ? packet
          : { seq: packet.seq, id: packet.id, epoch: packet.epoch, data: packet.data },
      )
    }
    return rows
  }
  private async schedule() {
    if (archiveEnabled(this.env) && (await this.ctx.storage.getAlarm()) === null)
      await this.ctx.storage.setAlarm(Date.now() + 600000)
  }
  private append(id: string, data: string, epoch: string) {
    const previous = this.sql
      .exec<{ seq: number; data: string; epoch: string }>(
        'SELECT seq,data,epoch FROM changes WHERE id=?',
        id,
      )
      .toArray()[0]
    if (previous) {
      if (previous.data !== data || previous.epoch !== epoch) throw Error('更新编号冲突')
      return previous.seq
    }
    const row = this.sql
      .exec<{ seq: number }>(
        'INSERT INTO changes(id,epoch,data) VALUES(?,?,?) RETURNING seq',
        id,
        epoch,
        data,
      )
      .one()
    this.broadcast(
      JSON.stringify({ t: 'pull', seq: row.seq, id, data: data.length < 240000 ? data : undefined }),
    )
    return row.seq
  }
  async fetch(req: Request): Promise<Response> {
    const user = JSON.parse(decodeURIComponent(req.headers.get('X-Client')!)) as Identity
    const owner = user.uid === this.env.OWNER_ID
    const url = new URL(req.url),
      path = pathOf(req)
    const id = req.headers.get('X-Device') || url.searchParams.get('device') || ''
    if (!/^[a-f0-9]{64}$/.test(id)) return fail('无效设备标识')
    const post = req.method === 'POST'
    const limit = owner && ['library', 'permissions'].includes(path) ? 32_000_000 : 8_000_000
    if (Number(req.headers.get('Content-Length')) > limit) return fail('更新过大，请分批操作', 413)
    const body = post ? await req.json<any>() : {}
    if (path === 'register' && post) {
      if (typeof body.pub !== 'string' || body.pub.length > 1024) return fail('无效公钥')
      if ((await fingerprint(body.pub)) !== id) return fail('设备指纹不匹配')
    }
    let m = this.member(id)
    if (path === 'register' && post && !m) {
      if (
        this.sql.exec<{ n: number }>('SELECT COUNT(*) n FROM devices WHERE uid=?', user.uid).one().n >=
        10
      )
        return fail('设备过多，请联系管理员')
      // A valid session alone can never add another device or re-enroll after revocation.
      const registered = this.ctx.storage.transactionSync(() => {
        if (
          !owner &&
          !this.sql
            .exec(
              'DELETE FROM invitations WHERE uid=? AND claimed=1 AND exp>? RETURNING uid',
              user.uid,
              Date.now(),
            )
            .toArray().length
        )
          return false
        this.sql.exec(
          "INSERT INTO devices VALUES(?,?,?,?,'pending','')",
          id,
          user.uid,
          user.login,
          body.pub,
        )
        return true
      })
      if (!registered) return fail('此设备需要新的管理员邀请', 403)
      m = this.member(id)
    }
    if (!m || m.uid !== user.uid) return fail('身份与设备不符', 403)
    const epoch = this.get('epoch')
    const vault = this.get('vault')
    if (path === 'register' && post) {
      if (
        owner &&
        m.role === 'owner' &&
        archiveEnabled(this.env) &&
        this.sql
          .exec('SELECT 1 FROM changes WHERE seq>? LIMIT 1', Number(this.get('archivedSeq')) || 0)
          .toArray().length
      )
        await this.schedule()
      return json({
        epoch,
        role: m.role,
        wrapped: m.wrapped,
        library:
          vault && m.role !== 'pending'
            ? { pub: this.get('vaultPub'), locked: m.role === 'owner' ? vault : undefined }
            : undefined,
      })
    }
    const admin = owner && m.role === 'owner'
    if (path === 'library' && post && owner && (!epoch || admin) && body.epoch === epoch) {
      const response = this.pages.install(epoch, id, body, !!vault)
      if (response.ok) {
        this.closePeers()
        await this.schedule()
      }
      return response
    }
    if (
      path === 'init' &&
      post &&
      owner &&
      !epoch &&
      cipher(body.wrapped, 1024) &&
      validId(body.epoch) &&
      cipher(body.snapshot)
    ) {
      this.ctx.storage.transactionSync(() => {
        this.put('epoch', body.epoch)
        this.sql.exec("UPDATE devices SET role='owner',wrapped=? WHERE id=?", body.wrapped, id)
        this.sql.exec(
          'INSERT INTO changes(id,epoch,data) VALUES(?,?,?)',
          crypto.randomUUID(),
          body.epoch,
          body.snapshot,
        )
      })
      await this.schedule()
      return json({ ok: true })
    }
    if (!epoch || (!vault && !m.wrapped) || m.role === 'pending') return fail('设备尚未获准', 403)
    if ((post ? body.epoch : url.searchParams.get('epoch')) !== epoch)
      return fail('工作空间密钥已更换，请刷新', 409)
    if (path === 'invite' && post && admin) {
      const ticket = invitation(body.login)
      if (ticket instanceof Response) return ticket
      this.sql.exec('DELETE FROM invitations WHERE exp<=?', Date.now())
      this.sql.exec(
        'INSERT INTO invitations(uid,login,exp) VALUES(?,?,?)',
        ticket.uid,
        ticket.login,
        ticket.exp,
      )
      return json({ code: await sign(this.env, ticket, 'invite') })
    }
    if (path === 'cancel-invite' && post && admin) {
      const cancelled = this.sql
        .exec('DELETE FROM invitations WHERE uid=? RETURNING uid', body.uid)
        .toArray()
      return cancelled.length ? json({ ok: true }) : fail('邀请已使用，请刷新设备列表', 409)
    }
    if (path === 'status')
      return json({
        permissions: admin && vault ? this.pages.permissions() : [],
        versions:
          admin && vault
            ? Object.fromEntries(
                this.sql
                  .exec<{ page: string; version: string }>('SELECT page,version FROM documents')
                  .toArray()
                  .map((d) => [d.page, d.version]),
              )
            : {},
        cursor: admin
          ? this.sql.exec<{ n: number }>('SELECT COALESCE(MAX(seq),0) n FROM changes').one().n
          : undefined,
        members: admin ? this.sql.exec('SELECT id,uid,login,pub,role FROM devices').toArray() : [],
        invitations: admin
          ? this.sql
              .exec('SELECT uid,login,exp FROM invitations WHERE exp>? ORDER BY exp', Date.now())
              .toArray()
          : [],
        archived: this.get('archivedAt'),
        error: this.get('archiveError'),
        github: archiveEnabled(this.env),
      })
    if (path === 'approve' && post && admin) {
      const peer = this.member(body.id)
      if (
        !peer ||
        peer.id === id ||
        peer.role !== 'pending' ||
        ((!vault || peer.uid === this.env.OWNER_ID) && !cipher(body.wrapped, 1024)) ||
        !['editor', 'viewer'].includes(body.role)
      )
        return fail('授权无效')
      const role = peer.uid === this.env.OWNER_ID ? 'owner' : body.role
      this.sql.exec(
        'UPDATE devices SET role=?,wrapped=? WHERE id=?',
        role,
        vault && role !== 'owner' ? '' : body.wrapped,
        peer.id,
      )
      this.closePeers(peer.id)
      return json({ ok: true })
    }
    if (vault) {
      if (path === 'pages' && !post) return this.pages.list(m)
      if (path === 'read-pages' && post) return this.pages.read(m, body.pages)
      let result: Response | undefined
      if (path === 'create-pages' && post) result = this.pages.create(epoch, m, body.pages)
      if (path === 'edit-page' && post) result = this.pages.edit(epoch, m, body)
      if (path === 'permissions' && post && admin)
        result = this.pages.change(epoch, body.pages, body.remove)
      if (result) {
        if (result.ok) {
          if (path === 'permissions' && body.remove) this.closePeers(body.remove)
          if (path === 'permissions') this.broadcast(JSON.stringify({ t: 'catalog' }))
          else if (path === 'create-pages') {
            for (const ws of this.ctx.getWebSockets()) {
              const client = ws.deserializeAttachment() as Session
              if (
                client.epoch === epoch &&
                client.exp > Date.now() &&
                (client.role === 'owner' || client.id === id)
              )
                try {
                  ws.send(JSON.stringify({ t: 'catalog' }))
                } catch {
                  /* detached */
                }
            }
          } else
            this.broadcast(
              JSON.stringify({ t: 'changed', page: body.page, version: body.version }),
              undefined,
              body.page,
              body.version,
            )
          await this.schedule()
        }
        return result
      }
      if (!['archive', 'socket'].includes(path)) return fail('请使用逐页加密版本', 403)
    }
    if (path === 'revoke' && post && admin && body.id !== id) {
      const peer = this.member(body.id)
      if (!peer) return fail('找不到设备', 404)
      if (peer.wrapped) {
        if (!validId(body.next) || body.next === epoch || !cipher(body.snapshot))
          return fail('更换密钥时需要有效快照')
        const latest = this.sql
          .exec<{ seq: number }>('SELECT COALESCE(MAX(seq),0) seq FROM changes')
          .one().seq
        if (body.cursor !== latest) return fail('撤销前有新修改，请同步后重试', 409)
        const others = this.sql
          .exec<Member>("SELECT * FROM devices WHERE id<>? AND wrapped<>''", peer.id)
          .toArray()
        if (!others.every((other) => cipher(body.keys?.[other.id], 1024)))
          return fail('请刷新设备列表', 409)
        this.ctx.storage.transactionSync(() => {
          for (const other of others)
            this.sql.exec('UPDATE devices SET wrapped=? WHERE id=?', body.keys[other.id], other.id)
          this.put('epoch', body.next)
          this.sql.exec('DELETE FROM devices WHERE id=?', peer.id)
          this.sql.exec(
            'INSERT INTO changes(id,epoch,data) VALUES(?,?,?)',
            crypto.randomUUID(),
            body.next,
            body.snapshot,
          )
        })
        this.closePeers()
        await this.schedule()
      } else this.sql.exec('DELETE FROM devices WHERE id=?', peer.id)
      return json({ ok: true })
    }
    if (path === 'changes' && !post) {
      const since = Number(url.searchParams.get('since')) || 0
      const entries = this.read(since, epoch)
      return json({
        entries,
        more:
          entries.length > 0 &&
          this.sql
            .exec('SELECT 1 FROM changes WHERE epoch=? AND seq>? LIMIT 1', epoch, entries.at(-1)!.seq)
            .toArray().length > 0,
      })
    }
    if (path === 'update' && post && m.role !== 'viewer') {
      if (!validId(body.id) || !cipher(body.data)) return fail('批次无效或过大', 413)
      const seq = this.append(body.id, body.data, epoch)
      await this.schedule()
      return json({ seq })
    }
    if (path === 'archive' && post && admin && archiveEnabled(this.env)) {
      await this.alarm()
      return this.get('archiveError') ? fail(this.get('archiveError'), 502) : json({ ok: true })
    }
    if (path === 'socket' && req.headers.get('Upgrade') === 'websocket') {
      const pair = new WebSocketPair()
      if (!vault) this.broadcast(JSON.stringify({ t: 'hello' }))
      this.ctx.acceptWebSocket(pair[1])
      pair[1].serializeAttachment({ ...user, id, role: m.role, epoch })
      return new Response(null, { status: 101, webSocket: pair[0] })
    }
    return fail('没有此权限', 403)
  }
  private closePeers(id?: string) {
    for (const ws of this.ctx.getWebSockets()) {
      const s = ws.deserializeAttachment() as Session
      if (!id || id === s.id) ws.close(4003, 'membership changed')
    }
  }
  webSocketMessage(ws: WebSocket, message: string | ArrayBuffer) {
    const s = ws.deserializeAttachment() as Session
    if (s.exp < Date.now() || this.get('epoch') !== s.epoch || this.member(s.id)?.role !== s.role) {
      ws.close(4003, 'refresh')
      return
    }
    if (typeof message !== 'string' || message.length > 300000) {
      ws.close(1009, 'size')
      return
    }
    try {
      const { t, data, page, version } = JSON.parse(message)
      if (this.get('vault')) {
        if (
          !['live', 'presence'].includes(t) ||
          !cipher(data) ||
          !this.pages.can(s, page, version, t === 'live')
        )
          return
        this.broadcast(JSON.stringify({ t, page, version, data }), ws, page, version)
        return
      }
      if ((t === 'live' && s.role !== 'viewer') || t === 'presence') {
        if (cipher(data)) this.broadcast(JSON.stringify({ t, data }), ws)
      }
    } catch {
      ws.close(1007, 'invalid')
    }
  }
  private archiving?: Promise<void>
  async alarm() {
    if (!this.archiving)
      this.archiving = this.archiveBatch().finally(() => {
        this.archiving = undefined
      })
    return this.archiving
  }
  private async archiveBatch() {
    const rows = this.read(Number(this.get('archivedSeq')) || 0)
    if (!rows.length) return
    const batch = rows.filter((row) => row.epoch === rows[0].epoch)
    try {
      await archive(this.env, batch)
      const last = batch.at(-1)!.seq
      this.put('archivedSeq', String(last))
      this.put('archivedAt', new Date().toISOString())
      this.put('archiveError', '')
      if (this.sql.exec('SELECT 1 FROM changes WHERE seq>? LIMIT 1', last).toArray().length)
        await this.ctx.storage.setAlarm(Date.now() + 30000)
    } catch (e) {
      this.put('archiveError', e instanceof Error ? e.message : '归档失败')
      await this.ctx.storage.setAlarm(Date.now() + 600000)
    }
  }
}
