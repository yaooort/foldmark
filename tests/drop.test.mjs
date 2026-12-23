// @vitest-environment jsdom
import 'fake-indexeddb/auto'
import { webcrypto } from 'node:crypto'
import { File } from 'node:buffer'
import { createApp, nextTick } from 'vue'
import { EditorView } from '@tiptap/pm/view'
import { test, expect, vi } from 'vitest'
import { Workspace } from '../src/core/sync'
import App from '../src/App.vue'
import { readAttachments } from '../src/core/attachments'

const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
)
const picture = (name) => new File([png], name, { type: 'image/png' })
test('screenshots without extensions render as images and the batch limit applies before loading', async () => {
  const [screenshot] = await readAttachments([picture('截图')])
  expect(screenshot).toMatchObject({ name: '截图.png', image: true })
  await expect(
    readAttachments([picture('one.png'), new File([new Uint8Array(4 * 1024 * 1024)], 'two.png')]),
  ).rejects.toThrow('一次最多')
  await expect(readAttachments([new File([], 'empty.gif')])).rejects.toThrow('为空')
})

function drag(target, type, files = []) {
  const event = new Event(type, { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'dataTransfer', {
    value: { types: files.length ? ['Files'] : ['text/plain'], files },
  })
  target.dispatchEvent(event)
  return event
}

test('page drops preserve the insert position and reload correctly, while read-only and text drags leave the page unchanged', async () => {
  vi.stubGlobal('isSecureContext', true)
  vi.stubGlobal('crypto', webcrypto)
  vi.stubGlobal('fetch', async () => ({
    headers: { get: () => 'application/json' },
    ok: true,
    json: async () => ({ mode: 'local' }),
  }))
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  URL.createObjectURL = () => 'blob:test'
  URL.revokeObjectURL = () => {}
  Range.prototype.getClientRects = () => []
  Range.prototype.getBoundingClientRect = () => new DOMRect()
  const host = document.body.appendChild(document.createElement('div'))
  const editor = () => host.querySelector('.ProseMirror')
  const images = () => Array.from(editor()?.querySelectorAll('img') ?? [], (img) => img.alt)
  const names = ['one.png', 'two.png']
  const files = names.map(picture)
  let app
  const boot = async () => {
    app = createApp(App)
    app.mount(host)
    await expect.poll(() => !!editor()).toBe(true)
  }
  try {
    await boot()
    const title = host.querySelector('.heading')
    expect(drag(title, 'dragover').defaultPrevented).toBe(false)
    expect(drag(title, 'dragover', files).defaultPrevented).toBe(true)
    await nextTick()
    expect(host.querySelector('.page-drop').textContent).toContain('松开鼠标')
    expect(drag(title, 'drop', files).defaultPrevented).toBe(true)
    await expect.poll(images).toEqual(names)
    expect(host.querySelector('.page-drop')).toBeNull()
    expect(editor().querySelector('img').src).toBe('blob:test')
    expect(editor().querySelector('img').previousElementSibling).toBeTruthy()
    await expect.poll(() => host.querySelector('.sync')?.textContent).toContain('已保存')
    app.unmount()
    await boot()
    expect(images()).toEqual(names)
    // jsdom has no layout engine. Use the position returned by ProseMirror for a drop at the start.
    const at = vi.spyOn(EditorView.prototype, 'posAtCoords').mockReturnValue({ pos: 1, inside: 0 })
    const first = picture('first.png')
    drag(editor().firstElementChild, 'drop', [first])
    await expect.poll(images).toEqual([first.name, ...names])
    expect(at).toHaveBeenCalled()
    at.mockRestore()
    await expect.poll(() => host.querySelector('.sync')?.textContent).toContain('已保存')
    app.unmount()
    vi.spyOn(Workspace.prototype, 'canEdit').mockReturnValue(false)
    await boot()
    expect(host.querySelector('.insert-image')).toBeNull()
    expect(drag(editor(), 'dragover', files).dataTransfer.dropEffect).toBe('none')
    expect(drag(editor(), 'drop', files).defaultPrevented).toBe(true)
    await nextTick()
    expect(images()).toEqual([first.name, ...names])
  } finally {
    app?.unmount()
    host.remove()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  }
}, 15000)
