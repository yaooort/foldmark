import { createHash, randomBytes } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'

const owner = process.argv[2] || 'admin'
if (!/^(admin|[0-9]+)$/.test(owner)) throw Error('可选参数应为 GitHub 数字用户 ID')
const random = () => randomBytes(32).toString('base64url')
const login = random()
const values = {
  OWNER_ID: owner,
  SESSION_SECRET: random(),
  ADMIN_HASH: createHash('sha256').update(login).digest('hex'),
}
const options = { mode: 0o600, flag: 'wx' }
await mkdir('.local', { mode: 0o700, recursive: true })
await writeFile('.local/管理员登录码.txt', login + '\n', options)
await writeFile('.local/deploy.json', JSON.stringify(values), options)
console.log('已生成 .local/管理员登录码.txt 和 .local/deploy.json。请离线妥善保管，切勿提交。')
