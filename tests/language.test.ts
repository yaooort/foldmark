// @vitest-environment jsdom
import 'fake-indexeddb/auto'
import { createApp, nextTick } from 'vue'
import { afterEach, expect, test, vi } from 'vitest'
import SignIn from '../src/components/SignIn.vue'
import { Book, seed } from '../src/core/book'
import { errorText, initLanguage, languageMode, locale, t } from '../src/i18n'
import { messages } from '../src/i18n/messages'

let stop: (() => void) | undefined
afterEach(() => {
  stop?.()
  vi.unstubAllGlobals()
  localStorage.clear()
})

function prefer(...languages: string[]) {
  vi.stubGlobal('navigator', { languages, language: 'zh-CN' })
  window.dispatchEvent(new Event('languagechange'))
}

test('browser preference, persistent override, cross-tab updates and automatic mode', () => {
  prefer('zh-Hant-TW', 'en')
  stop = initLanguage()
  expect(locale.value).toBe('zh-CN')
  prefer('en-GB', 'zh-CN')
  expect(locale.value).toBe('en')
  languageMode.value = 'zh'
  stop()
  stop = initLanguage()
  expect(locale.value).toBe('zh-CN')
  prefer('de-DE')
  expect(locale.value).toBe('zh-CN')
  languageMode.value = 'auto'
  expect(locale.value).toBe('en')
  expect(localStorage.length).toBe(0)
  window.dispatchEvent(new StorageEvent('storage', { key: 'foldmark.language', newValue: 'zh' }))
  expect(locale.value).toBe('zh-CN')
  window.dispatchEvent(new StorageEvent('storage', { key: 'foldmark.language', newValue: 'invalid' }))
  expect(locale.value).toBe('en')
  prefer()
  expect(locale.value).toBe('zh-CN')
})

test('a blocked preference store does not prevent switching languages', () => {
  prefer('en')
  vi.stubGlobal('localStorage', undefined)
  stop = initLanguage()
  expect(t('share')).toBe('Share')
  languageMode.value = 'zh'
  expect(t('share')).toBe('共享')
})

test('sign-in failures and controls switch together without losing form input', async () => {
  prefer('en-US')
  stop = initLanguage()
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
  history.replaceState(null, '', '/?cloud=1#sign-in-googleAdmin')
  const host = document.createElement('div')
  const app = createApp(SignIn, {
    session: { mode: 'cloud', codes: true, google: true },
    invitation: '',
  })
  app.mount(host)
  try {
    const alert = () => host.querySelector('[role=alert]')?.textContent
    expect(alert()).toContain('Only admins')
    expect(location.hash).toBe('')
    const picker = host.querySelector('select')!
    picker.value = 'zh'
    picker.dispatchEvent(new Event('change'))
    await nextTick()
    expect(alert()).toContain('仅限管理员')
    const field = host.querySelector('input')!
    field.value = 'example'
    field.dispatchEvent(new Event('input'))
    picker.value = 'auto'
    picker.dispatchEvent(new Event('change'))
    await nextTick()
    expect(host.querySelector('h1')?.textContent).toBe('Welcome back')
    expect(host.querySelector('input')?.value).toBe('example')
    expect(alert()).toBeUndefined()
  } finally {
    app.unmount()
    history.replaceState(null, '', '/')
  }
})

test('only new example pages are localized, with stable internal links', () => {
  prefer('en-US')
  stop = initLanguage()
  const book = new Book()
  seed(book)
  expect(book.get('start')?.title).toBe('Welcome to Foldmark')
  expect(book.markdown('start')).toContain('[📒  My notes](#page-notes)')
  expect(book.markdown('projects')).toContain('Task')
  book.update('notes', { title: '原始标题' })
  languageMode.value = 'zh'
  expect(book.get('notes')?.title).toBe('原始标题')
  expect(book.markdown('projects')).toContain('Task')
  expect(book.settings.get('name')).toBe('My workspace')
  book.destroy()
})

test('both catalogs have the same variables and keep filenames and user text intact', () => {
  for (const [zh, en] of Object.values(messages)) {
    const tokens = (s: string) => s.match(/\{\w+\}/g)?.sort()
    expect(tokens(en)).toEqual(tokens(zh))
    expect(en).not.toMatch(/\p{Script=Han}/u)
  }
  prefer('en')
  stop = initLanguage()
  expect(t('movePage', { title: '文档 {title}' })).toBe('Move “文档 {title}” to')
  expect(errorText('未导入 图片.jpg')).toBe('Skipped — 图片.jpg')
  expect(errorText('GitHub 写入未成功 403')).toBe('GitHub write failed. HTTP 403')
  expect(errorText('没有此页面的权限')).toMatch(/access/)
  languageMode.value = 'zh'
  expect(errorText('没有此页面的权限')).toBe('没有此页面的权限')
})
