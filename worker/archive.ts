import type { Env } from './auth'

export interface Packet {
  page?: string
  version?: string
  backup?: string | null
  seq: number
  id: string
  data: string
  epoch: string
}
export function archiveEnabled(env: Env) {
  return !!(env.REPO_TOKEN && env.DATA_REPO && /^[\w.-]+\/[\w.-]+$/.test(env.DATA_REPO))
}
// One immutable file per batch. Replays after a timeout are checked byte for byte.
export async function archive(env: Env, entries: Packet[]) {
  if (!archiveEnabled(env) || !entries.length) throw Error('未配置私有仓库')
  const repo = 'https://api.github.com/repos/' + env.DATA_REPO
  const headers = {
    Authorization: 'Bearer ' + env.REPO_TOKEN,
    'User-Agent': 'Foldmark',
    Accept: 'application/vnd.github+json',
  }
  const info = await fetch(repo, { headers })
  if (!info.ok) throw Error('无法读取仓库 ' + info.status)
  if ((await info.json<{ private: boolean }>()).private !== true) throw Error('仅允许私有数据仓库')
  const first = entries[0],
    last = entries.at(-1)!
  const path =
    repo +
    '/contents/foldmark/' +
    first.epoch +
    '/' +
    String(first.seq).padStart(12, '0') +
    '-' +
    last.id +
    '.enc'
  const content = JSON.stringify({ v: first.page ? 2 : 1, entries })
  const result = await fetch(path, {
    method: 'PUT',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: 'Save encrypted changes', content: btoa(content) }),
  })
  if (result.ok) return
  if ([409, 422].includes(result.status)) {
    const prev = await fetch(path, {
      headers: { ...headers, Accept: 'application/vnd.github.raw+json' },
    })
    if (prev.ok && (await prev.text()) === content) return
  }
  throw Error('GitHub 写入未成功 ' + result.status)
}
