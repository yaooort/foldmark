import { t, locale } from '../i18n'
import * as Y from 'yjs'
import { gzipSync, Unzip, UnzipInflate, zipSync, strFromU8, strToU8 } from 'fflate'
import Papa from 'papaparse'
import { Book, uuid, type Draft, type Page } from './book'

const MB = 1024 * 1024
const decode = (s: string) => {
  try {
    return decodeURIComponent(s)
  } catch {
    return s
  }
}
function normalize(path: string) {
  const parts: string[] = []
  for (const part of path.replaceAll('\\', '/').normalize('NFC').split('/')) {
    if (!part || part === '.') continue
    if (part === '..') {
      if (!parts.pop()) throw Error('压缩包路径超出根目录')
    } else parts.push(part)
  }
  return parts.join('/')
}
const base = (s: string) => s.slice(s.lastIndexOf('/') + 1)
const dir = (s: string) => s.substring(0, s.lastIndexOf('/'))
const stem = (s: string) => s.replace(/\.(md|markdown|csv)$/i, '')
const clean = (s: string) => s.replace(/[ -][0-9a-f]{32}(?:_all)?$/i, '').trim()
const notionId = (s: string) => s.match(/([0-9a-f]{32})(?=(?:_all)?(?:\.[a-z]+)?$)/i)?.[1]?.toLowerCase()
const safe = (s: string) =>
  s
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-')
    .replace(/^\.+|\.+$/g, '')
    .trim()
    .slice(0, 110) || t('untitled')

export function unpack(bytes: Uint8Array, max = 96 * MB) {
  const files = new Map<string, Uint8Array>()
  let total = 0,
    count = 0
  function unpackOne(data: Uint8Array, prefix = '', nested = false) {
    const reader = new Unzip((file) => {
      const path = normalize(prefix + file.name)
      if (!path || file.name.endsWith('/') || path.includes('__MACOSX/') || base(path).startsWith('.'))
        return
      if (++count > 5000 || (file.originalSize ?? 0) > max - total)
        throw Error('解压后超过 96 MB 或 5000 个文件，请分批导出')
      const chunks: Uint8Array[] = []
      let length = 0
      file.ondata = (error, chunk, final) => {
        if (error) throw error
        total += chunk.byteLength
        if (total > max) throw Error('解压内容过大，请分批导入')
        chunks.push(chunk)
        length += chunk.byteLength
        if (!final) return
        const buffer = new Uint8Array(length)
        let offset = 0
        for (const item of chunks) {
          buffer.set(item, offset)
          offset += item.length
        }
        if (!nested && /\.zip$/i.test(path) && /(?:Export|Part[-_ ]?\d)/i.test(base(path))) {
          unpackOne(buffer, dir(path) ? dir(path) + '/' : '', true)
        } else {
          if (files.has(path)) throw Error('压缩包存在同名路径，无法安全合并 ' + path)
          files.set(path, buffer)
        }
      }
      file.start()
    })
    reader.register(UnzipInflate)
    for (let n = 0; n < data.length; n += 8192)
      reader.push(data.subarray(n, n + 8192), n + 8192 >= data.length)
  }
  unpackOne(bytes)
  return files
}

function csvTable(text: string) {
  const { data, errors } = Papa.parse<string[]>(text, { skipEmptyLines: true })
  if (!data.length || errors.some((e) => e.type === 'Quotes')) throw Error('CSV 引号格式不正确')
  const cells = (row: string[]) =>
    '| ' + row.map((v) => v.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ')).join(' | ') + ' |'
  return [cells(data[0]), cells(data[0].map(() => '---')), ...data.slice(1).map(cells)].join('\n')
}

export function importFiles(book: Book, files: Map<string, Uint8Array>, parent = '', cloud = false) {
  const warnings: string[] = []
  const docs = new Map<string, Draft>(),
    paths = new Map<string, string>(),
    ids = new Map<string, string>()
  const assets = new Map<string, string>()
  const text = (p: string) => strFromU8(files.get(p)!).replace(/^\ufeff/, '')
  const root = uuid(),
    list: Draft[] = []
  let rank = Date.now()
  for (const path of files.keys()) {
    if (!/\.(md|markdown|csv)$/i.test(path)) continue
    if (files.get(path)!.length > 3 * MB) {
      warnings.push('页面超过 3 MB，跳过 ' + base(path))
      continue
    }
    if (/\.csv$/i.test(path) && files.has(stem(path) + '_all.csv')) continue
    const csv = /\.csv$/i.test(path)
    let body = text(path)
    const title = !csv && body.match(/^#\s+([^\n]+)\r?\n?/)
    if (title) body = body.slice(title[0].length).trimStart()
    if (csv) {
      try {
        body = csvTable(body)
      } catch {
        warnings.push('表格解析失败 ' + base(path))
        continue
      }
    }
    const d = {
      title: (title ? title[1] : clean(stem(base(path)))).trim() || t('untitled'),
      id: uuid(),
      body,
      icon: csv ? '📊' : '',
      order: ++rank,
    }
    docs.set(path, d)
    paths.set(path, d.id)
    if (csv) paths.set(path.replace(/_all\.csv$/, '.csv'), d.id)
    const n = notionId(base(path))
    if (n) ids.set(n, d.id)
  }
  if (!docs.size)
    throw Error('未找到 Markdown 或 CSV。请在 Notion 导出时选择 Markdown 和 CSV，并包含子页面。')
  const group = docs.size > 1 || files.size > 1
  if (group)
    list.push({
      id: root,
      title: t('notionTitle', { date: new Date().toLocaleDateString(locale.value) }),
      icon: '📦',
      body: '',
      parent,
      order: rank++,
    })
  const folderMap = new Map<string, string>()
  function folder(path: string): string {
    if (!path) return group ? root : parent
    const match =
      paths.get(path + '.md') ||
      paths.get(path + '.markdown') ||
      paths.get(path + '.csv') ||
      ids.get(notionId(base(path)) ?? '')
    if (match) return match
    if (folderMap.has(path)) return folderMap.get(path)!
    const id = uuid()
    folderMap.set(path, id)
    list.push({
      id,
      title: clean(base(path)),
      icon: '📁',
      parent: folder(dir(path)),
      order: ++rank,
      body: '',
    })
    return id
  }
  for (const [path, draft] of docs) {
    draft.parent = folder(dir(path))
    if (draft.parent === draft.id) draft.parent = group ? root : parent
    const transform = (line: string) =>
      line.replace(
        /(!?\[[^\]\n]*\])\((<[^>\n]+>|(?:[^()\n]|\([^()\n]*\))+)\)/g,
        (original, caption: string, raw: string) => {
          const url = raw
            .replace(/^<|>$/g, '')
            .replace(/\s+"[^"]*"$/, '')
            .trim()
          if (/^https?:\/\/(?:[^/]+\.)?notion\.(so|site)\//i.test(url)) {
            const id = ids.get(notionId(url.split(/[?#]/)[0]) ?? '')
            if (id) return caption + '(#page-' + id + ')'
          }
          if (/^(?:[a-z]+:|#|\/\/)/i.test(url)) return original
          let target = ''
          try {
            target = normalize((dir(path) ? dir(path) + '/' : '') + decode(url.split(/[?#]/)[0]))
          } catch {
            return original
          }
          const id = paths.get(target) || ids.get(notionId(base(target)) ?? '')
          if (id) return caption + '(#page-' + id + ')'
          const file = files.get(target)
          if (file && file.length <= 4 * MB) {
            if (!assets.has(target)) assets.set(target, uuid())
            return caption + '(#asset-' + assets.get(target) + ')'
          }
          warnings.push((file ? '附件超过 4 MB ' : '无法定位链接 ') + base(target))
          return original
        },
      )
    let fence = ''
    draft.body = draft.body
      .split('\n')
      .map((line) => {
        const boundary = line.match(/^\s*(~~~+|\x60{3,})/)
        if (boundary) {
          if (!fence) fence = boundary[1][0]
          else if (fence === boundary[1][0]) fence = ''
          return line
        }
        return fence ? line : transform(line)
      })
      .join('\n')
      .replace(/<aside[^>]*>([\s\S]*?)<\/aside>/gi, (_, s: string) =>
        s
          .trim()
          .split('\n')
          .map((v) => '> ' + v)
          .join('\n'),
      )
    list.push(draft)
  }
  for (const [path] of files)
    if (!paths.has(path) && !assets.has(path) && !docs.has(path) && !path.endsWith('index.html')) {
      warnings.push('未导入 ' + base(path))
    }
  // Construct in isolation. A malformed page cannot partially mutate the live book.
  const temp = new Book()
  for (const [path, id] of assets) temp.files.set(id, { name: base(path), bytes: files.get(path)! })
  for (const draft of list) temp.create(draft)
  const first = group ? root : list[0].id!
  if (group) {
    for (const page of list.filter((p) => p.id === root || p.icon === '📁')) {
      const links = list
        .filter((d) => d.parent === page.id)
        .map((d) => '[' + d.title.replace(/[[\]]/g, '') + '](#page-' + d.id + ')')
      if (links.length) temp.setBody(page.id!, links.join('\n\n'))
    }
  }
  const state = Y.encodeStateAsUpdate(temp.doc)
  try {
    if (cloud && gzipSync(state, { level: 3 }).length > 4800000)
      throw Error('单次团队导入超过 4.8 MB（压缩后），请分批导入或减少附件。此次没有写入。')
    book.importBook(temp, state)
  } finally {
    temp.destroy()
  }
  if ([...docs.keys()].some((k) => k.endsWith('.csv')))
    warnings.push('数据库已转为表格，视图、公式及关联需要手动核对')
  return { first, count: docs.size, assets: assets.size, warnings: [...new Set(warnings)] }
}
export async function importNotion(book: Book, file: File, parent = '', cloud = false) {
  if (file.size > 96 * MB) throw Error('压缩包超过 96 MB，请分批导入')
  const data = new Uint8Array(await file.arrayBuffer())
  const files = /\.zip$/i.test(file.name) ? unpack(data) : new Map([[file.name, data]])
  return importFiles(book, files, parent, cloud)
}

function relative(from: string, to: string) {
  const a = dir(from) ? dir(from).split('/') : [],
    b = to.split('/')
  while (a.length && a[0] === b[0]) {
    a.shift()
    b.shift()
  }
  return (
    '../'.repeat(a.length) +
    b.map((v) => encodeURIComponent(v).replace(/\(/g, '%28').replace(/\)/g, '%29')).join('/')
  )
}
export function exportZip(book: Book) {
  const used = new Set<string>()
  const name = new Map<string, string>()
  const tree = book.all().filter((p) => !book.parentChain(p.id).some((t) => t.deleted))
  const files: Record<string, Uint8Array> = Object.create(null)
  const locate = (p: Page): string => {
    if (name.has(p.id)) return name.get(p.id)!
    const parent = tree.find((q) => q.id === p.parent)
    name.set(p.id, safe(p.title))
    const prefix = parent ? locate(parent) + '/' : ''
    let value = prefix + safe(p.title),
      i = 1
    while (used.has(value.toLowerCase())) value = prefix + safe(p.title) + ' (' + ++i + ')'
    used.add(value.toLowerCase())
    name.set(p.id, value)
    return value
  }
  for (const p of tree) locate(p)
  for (const p of tree) {
    const key = name.get(p.id) + '.md'
    const md = book
      .markdown(p.id)
      .replace(/\]\(#(asset|page)-([a-z0-9-]+)\)/gi, (original, kind, id) => {
        if (kind === 'page' && name.has(id)) return '](' + relative(key, name.get(id) + '.md') + ')'
        const file = book.forPage(p.id).files.get(id)
        if (!file) return original
        const path = '_assets/' + id + '-' + safe(file.name)
        files[path] = file.bytes
        return '](' + relative(key, path) + ')'
      })
    files[key] = strToU8('# ' + p.title + '\n\n' + md + '\n')
  }
  return zipSync(files, { level: 3 })
}

export function download(name: string, bytes: Uint8Array | string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([typeof bytes === 'string' ? bytes : Uint8Array.from(bytes)]))
  a.download = safe(name)
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}
