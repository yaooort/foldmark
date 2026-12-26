import { signInErrors } from '../src/i18n/signIn'
import type { Workspace } from './index'

export interface Env {
  WORKSPACE: DurableObjectNamespace<Workspace>
  ASSETS: Fetcher
  ADMIN_HASH?: string
  OWNER_ID?: string
  GOOGLE_CLIENT_ID?: string
  GOOGLE_CLIENT_SECRET?: string
  GOOGLE_OWNER_EMAIL?: string
  OAUTH_ID?: string
  OAUTH_SECRET?: string
  SESSION_SECRET?: string
  DATA_REPO?: string
  REPO_TOKEN?: string
}
export const googleEnabled = (e: Env) =>
  !!(
    e.GOOGLE_CLIENT_ID &&
    e.GOOGLE_CLIENT_SECRET &&
    /^[^@\s]+@gmail\.com$/i.test(e.GOOGLE_OWNER_EMAIL || '')
  )
export const workspace = (e: Env) => e.WORKSPACE.get(e.WORKSPACE.idFromName('main'))
export interface Identity {
  uid: string
  login: string
  exp: number
}
export const configured = (e: Env) =>
  !!(
    e.OWNER_ID &&
    ((e.OAUTH_ID && e.OAUTH_SECRET) || googleEnabled(e) || /^[a-f0-9]{64}$/.test(e.ADMIN_HASH || '')) &&
    (e.SESSION_SECRET?.length ?? 0) >= 32
  )
export const json = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } })
export const fail = (msg: string, status = 400) => json({ error: msg }, status)
const encoder = new TextEncoder()
const encode = (s: string) => btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const decode = (s: string) => atob(s.replace(/-/g, '+').replace(/_/g, '/'))
const cookie = (r: Request, name: string) =>
  r.headers
    .get('cookie')
    ?.split(/;\s*/)
    .find((s) => s.startsWith(name + '='))
    ?.slice(name.length + 1)
const buildCookie = (name: string, val: string, ttl: number) =>
  name + '=' + val + '; HttpOnly; Secure; Path=/; SameSite=Lax; Max-Age=' + ttl
const hmac = (env: Env) =>
  crypto.subtle.importKey(
    'raw',
    encoder.encode(env.SESSION_SECRET),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  )
export async function sign(env: Env, user: Identity, purpose: 'session' | 'invite' = 'session') {
  const data = encode(encodeURIComponent(JSON.stringify({ ...user, purpose })))
  const mac = await crypto.subtle.sign('HMAC', await hmac(env), encoder.encode(data))
  return data + '.' + encode(String.fromCharCode(...new Uint8Array(mac)))
}
async function verify(token: string, env: Env, purpose: 'session' | 'invite'): Promise<Identity | null> {
  try {
    const [data, sig, extra] = token.split('.')
    if (!data || !sig || extra !== undefined) return null
    const valid = await crypto.subtle.verify(
      'HMAC',
      await hmac(env),
      Uint8Array.from(decode(sig), (v) => v.charCodeAt(0)),
      encoder.encode(data),
    )
    if (!valid) return null
    const user = JSON.parse(decodeURIComponent(decode(data)))
    return user.purpose === purpose && user.exp > Date.now()
      ? { uid: user.uid, login: user.login, exp: user.exp }
      : null
  } catch {
    return null
  }
}

export const identity = (r: Request, env: Env) => verify(cookie(r, '__Host-fm') || '', env, 'session')
export async function fingerprint(value: string) {
  const bytes = await crypto.subtle.digest('SHA-256', encoder.encode(value))
  return Array.from(new Uint8Array(bytes), (x) => x.toString(16).padStart(2, '0')).join('')
}
// A login code is a separate authentication factor, never a document key.
// Each invitation grants a new identity for exactly one device, even for identical names.
export function invitation(value: unknown) {
  if (typeof value !== 'string') return fail('需要成员昵称')
  const login = value.normalize('NFC').trim()
  if (!/^[\p{L}\p{N} _.-]{1,24}$/u.test(login) || login === '管理员')
    return fail('昵称请用 1 至 24 个常用文字或数字')
  return { uid: 'guest-' + crypto.randomUUID(), login, exp: Date.now() + 86400000 }
}
export async function access(req: Request, e: Env) {
  if (Number(req.headers.get('content-length')) > 4096) return fail('登录码过长')
  const { code } = await req.json<{ code?: unknown }>()
  if (typeof code !== 'string' || !code || code.length > 2048) return fail('请输入登录码')
  const exp = Date.now() + 30 * 86400000
  const user =
    (await fingerprint(code)) === e.ADMIN_HASH
      ? { uid: e.OWNER_ID!, login: '管理员' }
      : await verify(code, e, 'invite')
  if (!user || (user.uid !== e.OWNER_ID && !(await workspace(e).redeem(user.uid))))
    return fail('登录码无效，或邀请已使用、取消或过期', 403)
  const token = await sign(e, { ...user, exp })
  return new Response(JSON.stringify({ ok: true }), {
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      'Set-Cookie': buildCookie('__Host-fm', token, 30 * 86400),
    },
  })
}

export async function oauth(r: Request, e: Env, url: URL) {
  const google = url.pathname.startsWith('/api/google/')
  const provider = google ? 'google' : 'github'
  const callback = url.origin + (google ? '/api/google/callback' : '/api/callback')
  const client_id = (google ? e.GOOGLE_CLIENT_ID : e.OAUTH_ID)!
  const client_secret = (google ? e.GOOGLE_CLIENT_SECRET : e.OAUTH_SECRET)!
  const authorize = google
    ? 'https://accounts.google.com/o/oauth2/v2/auth'
    : 'https://github.com/login/oauth/authorize'
  const exchange = google
    ? 'https://oauth2.googleapis.com/token'
    : 'https://github.com/login/oauth/access_token'
  const headers = new Headers({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' })
  if (url.pathname.endsWith('/login')) {
    const verifier = crypto.randomUUID() + crypto.randomUUID()
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(verifier)))
    const state = provider + '-' + crypto.randomUUID()
    const args = new URLSearchParams({
      client_id,
      redirect_uri: callback,
      state,
      code_challenge: encode(String.fromCharCode(...digest)),
      code_challenge_method: 'S256',
    })
    if (google) {
      args.set('scope', 'openid email')
      args.set('response_type', 'code')
      args.set('prompt', 'select_account')
    }
    headers.set('Location', authorize + '?' + args)
    headers.append('Set-Cookie', buildCookie('__Host-fm-state', state + '.' + verifier, 600))
    return new Response(null, { status: 302, headers })
  }
  // Keep API failures as JSON. Browser navigations return to the localized sign-in screen.
  function signInError(reason: keyof typeof signInErrors, status: number) {
    if (!r.headers.get('Accept')?.includes('text/html')) return fail(signInErrors[reason][0], status)
    headers.set('Location', '/?cloud=1#sign-in-' + reason)
    return new Response(null, { status: 303, headers })
  }
  const [state, verifier] = (cookie(r, '__Host-fm-state') || '').split('.')
  const code = url.searchParams.get('code')
  if (
    !state?.startsWith(provider + '-') ||
    !verifier ||
    !code ||
    state !== url.searchParams.get('state')
  )
    return signInError('expired', 403)
  const res = await fetch(exchange, {
    method: 'POST',
    headers: { Accept: 'application/json' },
    body: new URLSearchParams({
      client_id,
      client_secret,
      grant_type: 'authorization_code',
      code,
      redirect_uri: callback,
      code_verifier: verifier,
    }),
  })
  const token = (await res.json<{ access_token?: string }>()).access_token
  if (!res.ok || !token) return signInError('failed', 401)
  const who = await fetch(
    google ? 'https://openidconnect.googleapis.com/v1/userinfo' : 'https://api.github.com/user',
    { headers: { 'User-Agent': 'Foldmark', Authorization: 'Bearer ' + token } },
  )
  if (!who.ok) return signInError('identity', 401)
  let uid: string, login: string
  if (google) {
    const user = await who.json<{ sub?: string; email?: string; email_verified?: boolean }>()
    if (!user.sub || !user.email || user.email_verified !== true) return signInError('unverified', 403)
    login = user.email.toLowerCase()
    const admin = login.endsWith('@gmail.com') && e.GOOGLE_OWNER_EMAIL?.trim().toLowerCase() === login
    if (!admin) return signInError('googleAdmin', 403)
    uid = e.OWNER_ID!
  } else {
    const user = await who.json<{ id: number; login: string }>()
    uid = String(user.id)
    login = user.login
    if (uid !== e.OWNER_ID) return signInError('githubAdmin', 403)
  }
  const session = await sign(e, { uid, login, exp: Date.now() + 86400000 * 7 })
  headers.append('Set-Cookie', buildCookie('__Host-fm', session, 604800))
  headers.append('Set-Cookie', buildCookie('__Host-fm-state', '', 0))
  headers.set('Location', '/?cloud=1')
  return new Response(null, { status: 302, headers })
}
export function logout() {
  return new Response(null, { status: 204, headers: { 'Set-Cookie': buildCookie('__Host-fm', '', 0) } })
}
