import { computed, ref } from 'vue'
import { messages } from './messages'
import { errors, prefixes } from './errors'

type Language = 'zh' | 'en'
type Mode = 'auto' | Language
const preference = 'foldmark.language'
const mode = ref<Mode>('auto')
const browser = ref<Language>('zh')
export const language = computed(() => (mode.value === 'auto' ? browser.value : mode.value))
export const locale = computed(() => (language.value === 'zh' ? 'zh-CN' : 'en'))

function parseMode(value: string | null): Mode {
  return value === 'zh' || value === 'en' ? value : 'auto'
}
export const languageMode = computed({
  get: () => mode.value,
  set(value: Mode) {
    mode.value = parseMode(value)
    try {
      if (mode.value === 'auto') localStorage.removeItem(preference)
      else localStorage.setItem(preference, mode.value)
    } catch {
      // The selection still works for this tab if storage is disabled.
    }
  },
})

function detectLanguage() {
  const preferred = navigator.languages?.[0] || navigator.language
  browser.value = /^zh(?:[-_]|$)/i.test(preferred) ? 'zh' : 'en'
}
function onStorage(event: StorageEvent) {
  if (event.key === preference || event.key === null) mode.value = parseMode(event.newValue)
}
export function initLanguage() {
  detectLanguage()
  try {
    mode.value = parseMode(localStorage.getItem(preference))
  } catch {
    mode.value = 'auto'
  }
  window.addEventListener('languagechange', detectLanguage)
  window.addEventListener('storage', onStorage)
  return () => {
    window.removeEventListener('languagechange', detectLanguage)
    window.removeEventListener('storage', onStorage)
  }
}

export function t(key: keyof typeof messages, params?: Record<string, string | number>): string {
  const text = messages[key][language.value === 'zh' ? 0 : 1]
  return params ? text.replace(/\{(\w+)\}/g, (_, k) => String(params[k])) : text
}

// Keep API errors and saved sync diagnostics stable. Translate only at display time.
export function errorText(message = ''): string {
  if (!message || language.value === 'zh') return message
  const translation = errors.get(message)
  if (translation) return translation
  for (const [prefix, text] of prefixes) {
    if (message.startsWith(prefix)) return text + ' ' + message.slice(prefix.length)
  }
  return message
}

// The code sign-in flow reserves this name for the administrator.
export function displayLogin(login: string): string {
  return login === '管理员' ? t('admin') : login
}
