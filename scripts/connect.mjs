import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { fileURLToPath } from 'node:url'

// One-off loopback setup. Sensitive form values only travel to GitHub (validation)
// and Cloudflare Secrets. Do not forward this port or log the request body.
const [repo, site] = process.argv.slice(2)
if (!/^[\w.-]+\/[\w.-]+$/.test(repo) || !/^https:\/\/[a-z0-9.-]+$/.test(site)) {
  console.error('npm run connect -- owner/private-repository https://your-worker.example')
  process.exit(1)
}
const csrf = randomBytes(24).toString('hex')
const target =
  'https://github.com/settings/personal-access-tokens/new?' +
  new URLSearchParams({
    name: 'Foldmark encrypted archive',
    description: 'Encrypted document archive for ' + repo,
    target_name: repo.split('/')[0],
    contents: 'write',
    expires_in: '365',
  })
function html(message = '') {
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
 <title>叠页 · 私有服务配置</title>
 <style>
 body{background:#f5f6f3;color:#203932;font:15px/1.72 system-ui;margin:5vh auto;padding:18px;max-width:660px}
 h1{font-size:26px}h2{font-size:19px;margin:0}form{background:white;border:1px solid #dae1dc;border-radius:16px;padding:22px 28px;margin:18px 0}a{color:#176756;font-weight:600}
 code{user-select:all;overflow-wrap:anywhere}input,button{border-radius:8px;padding:12px 15px;font:inherit}
 input{box-sizing:border-box;width:100%;margin:6px 0;border:1px solid #cbd6d1}
 button{background:#18564a;color:white;border:none;cursor:pointer;margin-top:10px}
 aside{padding:12px 20px;background:#e0ece4;border-radius:8px}
 </style>
 <h1>叠页 · 连接私有服务</h1>
 <p>此页面只在本机运行。两项可以分开设置，凭据将通过 Wrangler 写入 Cloudflare 的 Foldmark Worker Secrets。请不要在聊天中粘贴任何密钥。</p>
 ${message ? `<aside>${message}</aside>` : ''}
 <form method="post" action="/archive" autocomplete="off">
 <input type="hidden" name="csrf" value="${csrf}">
 <h2>GitHub 密文归档</h2>
 <p><a target="_blank" rel="noreferrer" href="${target}">创建细粒度令牌 ↗</a>，在 Repository access 下选 <b>Only select repositories</b>，仅选 <b>${repo}</b>。确认 Contents 为 Read and write，其余保留默认值。确认有效期后生成。</p>
 <input required type="password" name="token" placeholder="github_pat_…" autocomplete="off"><button>验证并启用私有归档</button>
 </form>
 <form method="post" action="/google" autocomplete="off">
 <input type="hidden" name="csrf" value="${csrf}">
 <h2>使用 Google 登录</h2>
 <p>在 <a target="_blank" rel="noreferrer" href="https://console.cloud.google.com/auth/clients">Google Auth Platform ↗</a> 选择项目，创建 Web 应用客户端。将下方地址添加到获授权的重定向 URI。</p>
 <code>${site}/api/google/callback</code>
 <p>Google 登录仅限绑定的管理员 Gmail。团队成员使用管理员签发的一次性邀请。</p>
 <input required name="id" placeholder="客户端 ID，以 .apps.googleusercontent.com 结尾">
 <input required type="password" autocomplete="off" name="secret" placeholder="客户端密钥">
 <input required name="email" type="email" placeholder="管理员本人 Gmail">
 <button>保存 Google 登录配置</button>
 </form></html>`
}
const wrangler = fileURLToPath(new URL('../node_modules/wrangler/bin/wrangler.js', import.meta.url))
function update(values) {
  return new Promise((resolve, reject) => {
    const proc = spawn(process.execPath, [wrangler, 'secret', 'bulk'], {
      stdio: ['pipe', 'ignore', 'ignore'],
    })
    proc.once('error', reject)
    proc.stdin.on('error', reject)
    proc.once('exit', (n) => (n === 0 ? resolve() : reject(Error())))
    proc.stdin.end(JSON.stringify(values))
  })
}
let busy = false
const server = createServer(async (req, res) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  // Keep Origin on this form's same-origin POST. Never send a referrer to external links.
  res.setHeader('Referrer-Policy', 'same-origin')
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
  )
  const host = '127.0.0.1:' + server.address().port
  if (req.headers.host !== host) return res.writeHead(403).end()
  if (req.method === 'GET' && req.url === '/') return res.end(html())
  if (
    req.method !== 'POST' ||
    req.headers.origin !== 'http://' + host ||
    !['/archive', '/google'].includes(req.url)
  )
    return res.writeHead(403).end()
  if (busy) return res.end(html('正在保存，请稍候。'))
  busy = true
  try {
    let body = ''
    for await (const part of req) {
      body += part
      if (body.length > 8192) return res.writeHead(413).end()
    }
    const data = new URLSearchParams(body)
    const field = (name) => data.get(name)?.trim() || ''
    if (field('csrf') !== csrf) return res.writeHead(403).end()
    if (req.url === '/archive') {
      const token = field('token')
      if (!/^github_pat_[A-Za-z0-9_]+$/.test(token)) return res.end(html('仅接受细粒度令牌。'))
      const check = await fetch('https://api.github.com/repos/' + repo, {
        headers: { Authorization: 'Bearer ' + token, 'User-Agent': 'Foldmark' },
        redirect: 'error',
        signal: AbortSignal.timeout(15000),
      })
      if (!check.ok) return res.end(html('无法访问数据仓库。请核对选中的仓库与有效期。'))
      const details = await check.json()
      if (!details.private || !details.permissions?.push) return res.end(html('仓库需要私有且可写。'))
      await update({ DATA_REPO: repo, REPO_TOKEN: token })
      console.log('GitHub archive configured')
      return res.end(html('GitHub 凭据已保存。请在团队空间的「共享」中点击「立即归档」核对写入。'))
    }
    const id = field('id'),
      secret = field('secret'),
      email = field('email').toLowerCase()
    if (
      !/^[a-z0-9_-]+\.apps\.googleusercontent\.com$/i.test(id) ||
      secret.length < 12 ||
      !/^[^@\s]+@gmail\.com$/.test(email)
    )
      return res.end(html('请核对 Google 客户端信息，管理员邮箱仅支持 Gmail。'))
    await update({
      GOOGLE_CLIENT_ID: id,
      GOOGLE_CLIENT_SECRET: secret,
      GOOGLE_OWNER_EMAIL: email,
    })
    console.log('Google login configured')
    res.end(html('Google 凭据已保存。刷新站点登录页即可测试。'))
  } catch {
    res.end(html('提交失败，请检查网络和 Wrangler 登录状态后重试。'))
  } finally {
    busy = false
  }
})
server.listen(0, '127.0.0.1', () => console.log('http://127.0.0.1:' + server.address().port + '/'))
setTimeout(() => server.close(), 3600000).unref()
