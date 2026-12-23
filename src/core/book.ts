import * as Y from 'yjs'
import { getSchema, type JSONContent } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { MarkdownManager } from '@tiptap/markdown'
import { TaskList, TaskItem } from '@tiptap/extension-list'
import { TableKit } from '@tiptap/extension-table'
import Image from '@tiptap/extension-image'
import { prosemirrorJSONToYXmlFragment, yXmlFragmentToProseMirrorRootNode } from '@tiptap/y-tiptap'

export const uuid = (): string => crypto.randomUUID()
export const imageType = (name: string) => /\.(png|jpe?g|webp|gif|avif)$/i.test(name)
export const mime = (name: string) =>
  imageType(name)
    ? 'image/' + name.split('.').pop()!.toLowerCase().replace('jpg', 'jpeg')
    : 'application/octet-stream'

export function extensions(resolve: (src: string) => string = () => '') {
  return [
    StarterKit.configure({
      undoRedo: false,
      link: {
        openOnClick: false,
        autolink: true,
        isAllowedUri: (url) => /^(?:https?:\/\/|mailto:|#)/i.test(url),
      },
    }),
    TaskList,
    TaskItem.configure({ nested: true }),
    TableKit.configure({ table: { resizable: false } }),
    Image.extend({
      renderHTML({ HTMLAttributes: attrs }) {
        const src = resolve(String(attrs.src || ''))
        return src
          ? ['img', { src, alt: attrs.alt || '', title: attrs.title || '' }]
          : ['span', { class: 'blocked-image' }, '▧ ' + (attrs.alt || '外部图片已阻止')]
      },
    }),
  ]
}
const base = extensions()
const schema = getSchema(base)
const md = new MarkdownManager({ extensions: base })
export type Page = {
  id: string
  parent: string
  title: string
  icon: string
  cover: string
  order: number
  deleted: boolean
}
export interface Attachment {
  name: string
  bytes: Uint8Array
}
export interface Draft extends Partial<Page> {
  title: string
  body: string
}
export class Book {
  readonly pages = this.doc.getMap<Y.Map<unknown>>('pages')
  readonly files = this.doc.getMap<Attachment>('files')
  readonly settings = this.doc.getMap<string>('settings')
  private urls = new Map<string, string>()
  constructor(readonly doc = new Y.Doc()) {}
  forPage(_id: string): Book {
    return this
  }
  observe(changed: () => void) {
    this.pages.observeDeep(changed)
    this.settings.observe(changed)
  }
  importBook(_source: Book, state: Uint8Array) {
    Y.applyUpdate(this.doc, state, 'import')
  }
  duplicate(id: string) {
    const { title, cover, icon, parent } = this.get(id)!
    const next = this.create({
      title: (title || '未命名') + ' 副本',
      cover,
      icon,
      parent,
      body: this.markdown(id),
    })
    const target = this.forPage(next),
      source = this.forPage(id)
    if (target !== source) copyFiles(source, target, id)
    return next
  }
  fragment(id: string) {
    return this.doc.getXmlFragment('body:' + id)
  }
  all(): Page[] {
    return [...this.pages.values()]
      .map((p) => p.toJSON() as Page)
      .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id))
  }
  get(id: string) {
    return this.pages.get(id)?.toJSON() as Page | undefined
  }
  parentChain(id: string): Page[] {
    const chain: Page[] = []
    const seen = new Set<string>()
    for (let p = this.get(id); p && !seen.has(p.id); p = this.get(p.parent)) {
      seen.add(p.id)
      chain.unshift(p)
    }
    return chain
  }
  update(id: string, patch: Partial<Omit<Page, 'id'>>) {
    const p = this.pages.get(id)
    if (!p) return
    this.doc.transact(() => {
      for (const [k, v] of Object.entries(patch)) if (p.get(k) !== v) p.set(k, v)
    })
  }
  move(id: string, parent: string, before = '') {
    if (this.parentChain(parent).some((p) => p.id === id) || id === before) return
    const siblings = this.all().filter((p) => p.parent === parent && p.id !== id)
    const at = siblings.findIndex((p) => p.id === before)
    const index = at === -1 ? siblings.length : at
    const prev = siblings[index - 1]?.order ?? 0
    this.update(id, { parent, order: (prev + (siblings[index]?.order ?? prev + 2048)) / 2 })
  }
  create(d: Draft) {
    const id = d.id ?? uuid()
    if (this.pages.has(id)) throw Error('页面已存在')
    const json = md.parse(d.body)
    this.doc.transact(() => {
      const fields: Page = {
        id,
        title: d.title,
        parent: d.parent ?? '',
        icon: d.icon ?? '',
        cover: d.cover ?? '',
        order: d.order ?? Date.now(),
        deleted: d.deleted ?? false,
      }
      const p = new Y.Map<unknown>()
      this.pages.set(id, p)
      for (const [k, v] of Object.entries(fields)) p.set(k, v)
      this.fill(id, json)
    })
    return id
  }
  private fill(id: string, json: JSONContent) {
    const f = this.fragment(id)
    if (f.length) f.delete(0, f.length)
    prosemirrorJSONToYXmlFragment(schema, json, f)
  }
  setBody(id: string, content: string) {
    const json = md.parse(content)
    this.doc.transact(() => this.fill(id, json))
  }
  markdown(id: string) {
    return md.serialize(yXmlFragmentToProseMirrorRootNode(this.fragment(id), schema).toJSON())
  }
  addFile(name: string, bytes: Uint8Array) {
    const id = uuid()
    this.files.set(id, { name, bytes })
    return '#asset-' + id
  }
  url(src: string) {
    if (!src.startsWith('#asset-')) return ''
    const id = src.slice(7),
      file = this.files.get(id)
    if (!file || !imageType(file.name)) return ''
    if (!this.urls.has(id))
      this.urls.set(
        id,
        URL.createObjectURL(new Blob([Uint8Array.from(file.bytes)], { type: mime(file.name) })),
      )
    return this.urls.get(id)!
  }
  destroy() {
    for (const url of this.urls.values()) URL.revokeObjectURL(url)
    this.doc.destroy()
  }
}

// Follow links embedded in the page, never copy a shared attachment map wholesale.
function copyFiles(source: Book, target: Book, id: string) {
  const root = yXmlFragmentToProseMirrorRootNode(source.fragment(id), schema)
  root.descendants((node) => {
    const sources = [node.attrs.src, ...node.marks.map((mark) => mark.attrs.href)]
    for (const src of sources) {
      if (typeof src !== 'string' || !src.startsWith('#asset-')) continue
      const key = src.slice(7),
        file = source.files.get(key)
      if (file && !target.files.has(key)) target.files.set(key, file)
    }
  })
}

// Splitting a legacy Y.Doc by filtering its update bytes would retain unrelated CRDT state.
// Rebuild only this page's fields, rich text and referenced files in a fresh document.
export function isolate(source: Book, id: string) {
  const one = new Book()
  const original = source.forPage(id)
  const fields = original.get(id)
  if (!fields || fields.id !== id) throw Error('找不到要迁移的页面')
  one.doc.transact(() => {
    one.create({ ...fields, body: '' })
    const root = yXmlFragmentToProseMirrorRootNode(original.fragment(id), schema)
    const target = one.fragment(id)
    if (target.length) target.delete(0, target.length)
    prosemirrorJSONToYXmlFragment(schema, root.toJSON(), target)
    copyFiles(original, one, id)
  })
  return one
}

export function seed(b: Book) {
  const start = 'start',
    notes = 'notes',
    projects = 'projects',
    team = 'team'
  b.doc.transact(() => {
    b.settings.set('name', '我的工作空间')
    b.create({
      id: start,
      title: '欢迎使用叠页',
      icon: '👋',
      cover: 'mountain',
      order: 1,
      body: '这是你的第一篇文档。点击任意位置开始写作，所有改动都会自动保存。\n\n> 💡  输入 **/** 唤出命令菜单，或选中文字调整格式。\n\n## 从这里开始\n\n- [x] 打开你的第一个工作空间\n- [ ] 新建一个页面，记录今天的灵感\n- [ ] 从 Notion 导入已有的文档\n\n## 探索工作空间\n\n[📒  我的笔记](#page-notes)　[🗂️  项目计划](#page-projects)　[📘  使用指南](#page-guide)',
    })
    b.create({
      id: notes,
      title: '我的笔记',
      icon: '📒',
      order: 2,
      body: '## 随手记\n\n记下一个想法，或者把它变成一篇子页面。\n\n[💡 灵感收集](#page-ideas)',
    })
    b.create({
      id: 'ideas',
      parent: notes,
      title: '灵感收集',
      icon: '💡',
      body: '## 值得尝试的事\n\n- [ ] 做一个阅读清单\n- [ ] 整理旅行中的照片',
    })
    b.create({
      id: projects,
      title: '项目计划',
      icon: '🗂️',
      order: 3,
      body: '## 本周目标\n\n| 任务 | 状态 |\n| --- | --- |\n| 整理文档 | 进行中 |\n| 团队评审 | 待开始 |',
    })
    b.create({
      id: team,
      title: '会议纪要',
      icon: '📝',
      order: 4,
      body: '## 议题\n\n## 讨论摘要\n\n## 行动项\n\n- [ ] 整理下一步计划',
    })
    b.create({
      id: 'guide',
      title: '使用指南',
      icon: '📘',
      order: 5,
      body: '## 编辑与组织\n\n用 **/** 插入标题、清单、表格和代码。拖动左侧页面到另一页上可嵌套，拖到两页之间可调整顺序。\n\n## 从 Notion 搬家\n\n在 Notion 选择 Markdown 和 CSV 并包含子页面与附件。打开左下角的「导入」，选择导出的 ZIP 文件即可。\n\n## 隐私与备份\n\n本地工作空间保存在当前浏览器。清理网站数据前请先从右上角菜单导出文档。云端协作需要管理员配置服务，并核对设备指纹。',
    })
  })
}
