// @vitest-environment jsdom
import { test, expect } from 'vitest'
import { Book, seed } from '../src/core/book'
import { importFiles, unpack, exportZip } from '../src/core/transfer'
import { strToU8, zipSync, strFromU8 } from 'fflate'
import * as Y from 'yjs'

test('workspace can be reopened, reorganized and exported', () => {
  const b = new Book()
  seed(b)
  const c = new Book()
  Y.applyUpdate(c.doc, Y.encodeStateAsUpdate(b.doc))
  expect(c.markdown('start')).toContain('唤出命令')
  expect(c.markdown('start')).toContain('[x]')
  c.move('notes', 'ideas')
  expect(c.get('notes')?.parent).toBe('')
  expect(c.markdown('projects')).toContain('任务')
  c.setBody('projects', '## 替换')
  expect(c.markdown('projects')).toContain('替换')
})

test('Notion split ZIP, nested Chinese pages, image, duplicate label, CSV and link restoration', () => {
  const parent = '首页 ' + 'a'.repeat(32),
    child = '页面 ' + 'b'.repeat(32)
  const part = zipSync({
    [parent + '.md']: strToU8(
      '# 首页\n\n[前往](' + encodeURIComponent(parent) + '/' + encodeURIComponent(child) + '.md)',
    ),
    [parent + '/' + child + '.md']: strToU8(
      '# 页面\n\n![插图](image%201.png)\n\n[首页](../' + encodeURIComponent(parent) + '.md)',
    ),
    [parent + '/image 1.png']: new Uint8Array([2, 3, 4]),
    [parent + '/清单.csv']: strToU8('名称,内容\n试验,"A,B"\n'),
  })
  const b = new Book()
  const report = importFiles(b, unpack(zipSync({ 'Export Part-1.zip': part })))
  expect(report.count).toBe(3)
  expect(report.assets).toBe(1)
  const home = b.all().find((t) => t.title === '首页')!,
    page = b.all().find((t) => t.title === '页面')!
  expect(page.parent).toEqual(home.id)
  expect(b.markdown(home.id)).toContain('](#page-' + page.id + ')')
  expect(b.markdown(page.id)).toContain('](#asset-')
  expect(b.markdown(b.all().find((t) => t.title === '清单')!.id)).toContain('A,B')
  const exported = unpack(exportZip(b))
  expect(Object.keys(Object.fromEntries(exported)).some((k) => k.endsWith('/首页/页面.md'))).toBeTruthy()
  expect(strFromU8([...exported.entries()].find(([k]) => k.endsWith('/首页.md'))![1])).toContain('.md)')
  const image = [...exported.entries()].find(([k]) => k.endsWith('image 1.png'))!
  expect(Array.from(image[1])).toEqual([2, 3, 4])
  const roundtrip = new Book()
  const again = importFiles(roundtrip, exported)
  expect(again.assets).toBe(1)
  expect(roundtrip.all().find((p) => p.title === '页面')?.parent).toBe(
    roundtrip.all().find((p) => p.title === '首页')?.id,
  )
})
test('reject traversal and oversize archives', () => {
  expect(() => unpack(zipSync({ '../foo.md': strToU8('x') }))).toThrow()
  expect(() => unpack(zipSync({ 'large.md': new Uint8Array(1024) }), 100)).toThrow()
})
