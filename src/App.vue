<script setup lang="ts">
import { t, locale, displayLogin, errorText } from './i18n'
import { ref, shallowRef, computed, nextTick, watch, watchEffect, onMounted, onUnmounted } from 'vue'
import {
  Search,
  Plus,
  Star,
  Ellipsis,
  FilePlus2,
  FileText,
  PanelLeft,
  ChevronsLeft,
  BookOpen,
  Trash2,
  ChevronDown,
  ChevronRight,
  Check,
  X,
  Settings2,
  History,
  Image,
  ImagePlus,
  SmilePlus,
  Download,
  Code2,
  Copy,
  Maximize2,
  RotateCcw,
  ArrowRight,
  Share2,
  Link2,
  HardDrive,
  LockKeyhole,
  CloudCheck,
  FolderInput,
  FileArchive,
  Moon,
  Sun,
  ArrowRightToLine,
  CheckCircle2,
  AlertCircle,
  CornerDownLeft,
  LoaderCircle,
} from '@lucide/vue'
import DocumentEditor from './components/DocumentEditor.vue'
import TreeItem from './components/TreeItem.vue'
import Cover from './components/Cover.vue'
import Sharing from './components/Sharing.vue'
import LanguagePicker from './components/LanguagePicker.vue'
import SignIn from './components/SignIn.vue'
import type { Workspace } from './core/sync'
import { openWorkspace, TeamSpace } from './core/team'
import { startupSession, Cloud, recoverArchive, type Session } from './core/cloud'
import { importNotion, exportZip, download } from './core/transfer'
import { pref, setPref } from './core/storage'
import { type Page } from './core/book'
import { draggingFiles } from './core/attachments'

const space = shallowRef<Workspace | TeamSpace>(),
  waiting = shallowRef<Cloud>()
const needsLogin = ref(false)
const invitation = location.hash.startsWith('#join-') ? location.hash.slice(6) : ''
if (invitation) history.replaceState(null, '', location.pathname + '?cloud=1')
const session = shallowRef<Session>({ mode: 'local' })
const title = ref<HTMLInputElement>(),
  searchInput = ref<HTMLInputElement>(),
  scroller = ref<HTMLElement>()
const editor = ref<InstanceType<typeof DocumentEditor>>()
const active = ref(''),
  revision = ref(0),
  bodyRevision = ref(0)
const peers = ref<{ name: string; color: string }[]>([])
const small = ref(innerWidth <= 760),
  side = ref(!small.value),
  wide = ref(false),
  dark = ref(false)
const expanded = ref(new Set<string>()),
  favorites = ref(new Set<string>()),
  recent = ref<string[]>([])
const modal = ref(''),
  menu = ref(''),
  menuId = ref(''),
  left = ref(0),
  top = ref(0),
  popover = ref<HTMLElement>()
const query = ref(''),
  selected = ref(0),
  msg = ref(''),
  fatal = ref(''),
  busy = ref(false),
  issue = ref('')
const fileInput = ref<HTMLInputElement>(),
  recovery = ref(''),
  restore = ref(false),
  dragOver = ref(false)
const report = ref<Awaited<ReturnType<typeof importNotion>>>()
const historyList = ref<{ at: number; body: string }[]>([])
const version = ref(-1),
  source = ref(''),
  original = ref(''),
  name = ref('')
const w = () => space.value!
const book = () => w().book
const canEdit = (id: string) => !!space.value?.canEdit(id)
const editable = computed(() => canEdit(active.value))
const canCreate = computed(() => !!space.value?.canWrite)
const canManage = computed(() => !space.value?.cloud || space.value.cloud.role === 'owner')
const shareTeam = ref(false)
let originalName = ''
const migrated = ref(false)
async function recoverySaved() {
  await setPref('recovery-notice:' + w().epoch, true)
  migrated.value = false
}
function openSharing(team = false) {
  shareTeam.value = team
  show('share')
}
const titleOf = (p?: Page) => p?.title || t('untitled')
const buttons = [
  '👋',
  '📝',
  '📒',
  '📘',
  '📚',
  '🗂️',
  '📌',
  '🗒️',
  '💡',
  '🔖',
  '🛠️',
  '🧩',
  '💻',
  '📊',
  '📅',
  '🧭',
  '✨',
  '🚀',
  '🎯',
  '🌱',
  '🌿',
  '🌊',
  '☀️',
  '🍊',
  '☕',
  '🏔️',
  '🌙',
  '🌻',
  '🤍',
  '⭐',
  '✅',
  '🔒',
]
const pages = computed(() => {
  void revision.value
  return space.value?.book.all() || []
})
const live = computed(() =>
  pages.value.filter(
    (p) =>
      !p.deleted &&
      !book()
        .parentChain(p.parent)
        .some((v) => v.deleted),
  ),
)
const visibleIds = computed(() => new Set(live.value.map((p) => p.id)))
const roots = computed(() => live.value.filter((p) => !visibleIds.value.has(p.parent)))
const tree = computed(() => {
  const map = new Map<string, Page[]>()
  for (const p of live.value) {
    if (!map.has(p.parent)) map.set(p.parent, [])
    map.get(p.parent)!.push(p)
  }
  return map
})
const page = computed(() => live.value.find((p) => p.id === active.value))
const crumbs = computed(() => {
  void revision.value
  return active.value && space.value ? book().parentChain(active.value) : []
})
const starred = computed(() => live.value.filter((p) => favorites.value.has(p.id)))
const workspaceName = computed(() => {
  void revision.value
  return (
    space.value?.book.settings.get('name') ||
    (space.value?.cloud ? t('teamWorkspace') : t('myWorkspace'))
  )
})
const stateText = computed(() => {
  const s = space.value
  if (!s) return ''
  if (s.error.value) return t('saveError')
  if (!s.saved.value) return t('saving')
  if (!s.cloud) return t('saved')
  if (!s.connected.value) return t('offline')
  if (s.pending.value) return t('pending')
  return page.value && !editable.value ? t('readOnly') : t('synced')
})
const outline = computed(() => {
  void bodyRevision.value
  return editor.value?.outline() || []
})
const matches = computed(() => {
  const q = query.value.trim().toLocaleLowerCase()
  if (!q)
    return [...live.value]
      .sort((a, b) => recent.value.indexOf(b.id) - recent.value.indexOf(a.id))
      .slice(0, 15)
  return live.value.filter((p) =>
    [p.title, book().markdown(p.id)].join('\n').toLocaleLowerCase().includes(q),
  )
})
const destinations = computed(() =>
  live.value.filter(
    (p) =>
      p.title.toLowerCase().includes(query.value.toLowerCase()) &&
      !book()
        .parentChain(p.id)
        .some((parent) => parent.id === menuId.value),
  ),
)
const prefKey = (key: string) => w().scope + ':' + key
let messageTimer = 0
function notify(text: string) {
  msg.value = text
  clearTimeout(messageTimer)
  messageTimer = window.setTimeout(() => (msg.value = ''), 3500)
}
function close() {
  if (busy.value) return
  if (modal.value === 'share' && waiting.value) {
    location.replace('/?local=1')
    return
  }
  if (modal.value === 'source' && source.value !== original.value && !confirm(t('discardSource'))) return
  menu.value = ''
  modal.value = ''
  issue.value = ''
  recovery.value = ''
}
function popup(type: string, evt: MouseEvent, id = active.value) {
  if (menu.value === type && id === menuId.value) {
    menu.value = ''
    return
  }
  const el = evt.currentTarget as HTMLElement
  const rect = el.getBoundingClientRect()
  menuId.value = id
  menu.value = type
  left.value = rect.left
  top.value = rect.bottom + 6
  nextTick(() => {
    const bar = popover.value
    if (!bar) return
    left.value = Math.min(innerWidth - bar.offsetWidth - 10, Math.max(8, rect.left))
    top.value = Math.max(8, Math.min(innerHeight - bar.offsetHeight - 10, rect.bottom + 6))
  })
}
function show(type: string) {
  menu.value = ''
  issue.value = ''
  modal.value = type
  if (type === 'search' || type === 'move') {
    query.value = ''
    selected.value = 0
    nextTick(() => searchInput.value?.focus())
  }
  if (type === 'import') {
    report.value = undefined
    restore.value = false
    recovery.value = ''
  }
  if (type === 'settings') name.value = originalName = workspaceName.value
  if (type === 'history') {
    historyList.value = []
    version.value = -1
    void w()
      .history(active.value)
      .then((h) => {
        historyList.value = h
        if (h.length) version.value = 0
      })
  }
  if (type === 'source') source.value = original.value = book().markdown(active.value)
}
function searchMove(delta: number) {
  if (matches.value.length) {
    selected.value = (selected.value + delta + matches.value.length) % matches.value.length
    nextTick(() => document.querySelector('.result.highlight')?.scrollIntoView({ block: 'nearest' }))
  }
}
function snapshot() {
  if (active.value && editable.value && book().get(active.value))
    void w()
      .snapshot(active.value, book().markdown(active.value))
      .catch(() => notify(t('historyError')))
}
function navigate(id: string, remember = true) {
  const entry = live.value.find((p) => p.id === id)
  if (!entry) {
    notify(t('noPage'))
    return
  }
  if (active.value !== id) snapshot()
  menu.value = ''
  modal.value = ''
  active.value = id
  if (small.value) side.value = false
  for (const parent of book().parentChain(id).slice(0, -1)) expanded.value.add(parent.id)
  recent.value = recent.value
    .filter((v) => v !== id)
    .concat(id)
    .slice(-20)
  void setPref(prefKey('recent'), [...recent.value])
  if (remember && location.hash !== '#page-' + id) history.pushState(null, '', '#page-' + id)
  if (scroller.value) scroller.value.scrollTop = 0
}
function add(parent = '') {
  if (!canCreate.value || (parent && !canEdit(parent))) return
  const id = book().create({ parent, title: '', body: '' })
  if (parent) expanded.value.add(parent)
  navigate(id)
  nextTick(() => title.value?.focus())
}
function toggle(id: string) {
  if (expanded.value.has(id)) expanded.value.delete(id)
  else expanded.value.add(id)
  void setPref(prefKey('expanded'), [...expanded.value])
}
function favorite(id: string) {
  if (favorites.value.has(id)) favorites.value.delete(id)
  else favorites.value.add(id)
  void setPref(prefKey('stars'), [...favorites.value])
  menu.value = ''
}
function move(id: string, parent: string, before = '') {
  if (!canEdit(id)) return
  book().move(id, parent, before)
  if (parent) expanded.value.add(parent)
  void setPref(prefKey('expanded'), [...expanded.value])
  menu.value = ''
  if (modal.value === 'move') {
    close()
    notify(t('moved'))
  }
}
const actions = {
  open: navigate,
  add,
  toggle,
  menu: (id: string, e: MouseEvent) => popup('actions', e, id),
  move,
}
function duplicate(id: string) {
  if (canCreate.value && canEdit(id)) navigate(book().duplicate(id))
}
function remove(id: string) {
  if (!canEdit(id)) return
  book().update(id, { deleted: true })
  menu.value = ''
  if (!page.value) {
    active.value = ''
    if (roots.value.length) navigate(roots.value[0].id)
  }
  notify(t('trashed'))
}
function undoDelete(p: Page) {
  for (const parent of book().parentChain(p.id))
    if (canEdit(parent.id)) book().update(parent.id, { deleted: false })
  navigate(p.id)
}
function titleEnter(event: KeyboardEvent) {
  if (event.isComposing || event.keyCode === 229) return
  event.preventDefault()
  editor.value?.focus()
}
function rename(text: string) {
  if (!editable.value) return
  book().update(active.value, { title: text.slice(0, 200) })
}
function setIcon(icon: string) {
  if (!editable.value) return
  book().update(active.value, { icon })
  close()
}
function setCover(cover: string) {
  if (!editable.value) return
  book().update(active.value, { cover })
  close()
}
function settings() {
  if (canManage.value && name.value !== originalName) {
    book().settings.set(
      'name',
      name.value.trim() || (space.value?.cloud ? t('teamWorkspace') : t('myWorkspace')),
    )
  }
  close()
}
function saveSource() {
  if (!editable.value) return
  if (original.value !== book().markdown(active.value)) {
    issue.value = t('sourceConflict')
    return
  }
  if (original.value !== source.value) {
    snapshot()
    book().setBody(active.value, source.value)
  }
  original.value = source.value
  close()
}
function recoverVersion() {
  if (!editable.value) return
  if (!historyList.value[version.value] || !confirm(t('replaceVersion'))) return
  snapshot()
  book().setBody(active.value, historyList.value[version.value].body)
  close()
}
function exportAll() {
  download('Foldmark-' + new Date().toISOString().slice(0, 10) + '.zip', exportZip(book()))
  menu.value = ''
  notify(t('exported'))
}
async function copyLink(id: string) {
  try {
    await navigator.clipboard.writeText(
      location.origin + location.pathname + (w().cloud ? '?cloud=1' : '?local=1') + '#page-' + id,
    )
    notify(w().cloud ? t('copiedTeamLink') : t('copiedLocalLink'))
  } catch {
    notify(t('clipboardError'))
  }
  menu.value = ''
}
const dropping = ref(false)
function fileOver(e: DragEvent) {
  if (!draggingFiles(e)) return
  e.preventDefault()
  if (e.dataTransfer) e.dataTransfer.dropEffect = editable.value && page.value ? 'copy' : 'none'
  dropping.value = true
}
function fileLeave(e: DragEvent) {
  const target = e.currentTarget as HTMLElement
  if (!(e.relatedTarget instanceof Node) || !target.contains(e.relatedTarget)) dropping.value = false
}
function fileDrop(e: DragEvent) {
  dropping.value = false
  if (!draggingFiles(e)) return
  e.preventDefault()
  e.stopPropagation()
  if (!page.value || !editable.value) {
    notify(t('insertEditable'))
    return
  }
  editor.value?.dropFiles(e)
}
async function importFile(file?: File) {
  if (!file || !canCreate.value || busy.value) return
  busy.value = true
  issue.value = ''
  dragOver.value = false
  await new Promise((resolve) => setTimeout(resolve, 40))
  try {
    if (restore.value) {
      const recovered = await recoverArchive(file, recovery.value)
      const bytes = exportZip(recovered)
      recovered.destroy()
      recovery.value = ''
      file = new File([Uint8Array.from(bytes)], t('restoreFile'))
    }
    const result = await importNotion(book(), file, '', !!w().cloud)
    await w().flush()
    if (!w().saved.value) throw Error('浏览器本地保存失败，请勿关闭此页，先导出备份')
    report.value = result
    expanded.value.add(result.first)
    if (!result.warnings.length) {
      navigate(result.first)
      notify(t('importSummary', { count: result.count, assets: result.assets }))
    }
  } catch (e) {
    issue.value = (e as Error).message
  } finally {
    busy.value = false
    if (fileInput.value) fileInput.value.value = ''
  }
}
function keys(e: KeyboardEvent) {
  if (e.isComposing) return
  if (e.key === 'Escape') {
    close()
    return
  }
  if (!(e.metaKey || e.ctrlKey) || !space.value) return
  if (e.key.toLowerCase() === 's') {
    e.preventDefault()
    snapshot()
    w()
      .sync()
      .then(() => notify(w().error.value || stateText.value))
      .catch((err) => notify(err.message))
    return
  }
  if (modal.value) return
  switch (e.key.toLowerCase()) {
    case 'k':
    case 'p':
      e.preventDefault()
      show('search')
      break
    case '\\':
      e.preventDefault()
      side.value = !side.value
      break
    case 'n':
      e.preventDefault()
      add()
      break
  }
}
function resize() {
  const now = innerWidth <= 760
  if (now !== small.value) {
    small.value = now
    side.value = !now
  }
}
function onPop() {
  const id = location.hash.slice(6)
  if (id && space.value) navigate(id, false)
}
let snapshotTimer = 0
async function boot() {
  fatal.value = ''
  try {
    if (!window.isSecureContext) throw Error('加密功能需要 HTTPS 或 localhost 访问')
    let cloud: Cloud | undefined
    const params = new URLSearchParams(location.search)
    const team = !params.has('local')
    const startup = await startupSession(team, !!invitation)
    session.value = startup.session
    const user = session.value.user
    if (team && session.value.mode === 'cloud' && (!user || invitation)) {
      needsLogin.value = true
      return
    }
    if (team && user) {
      const c = await Cloud.register(user, startup.offline)
      if (c.role === 'pending') {
        waiting.value = c
      } else {
        cloud = c
        await setPref('user', user)
      }
    }
    const s = (space.value = await openWorkspace(cloud))
    if (s instanceof TeamSpace && s.cloud.role === 'owner') {
      migrated.value = !(await pref('recovery-notice:' + s.epoch))
    }
    s.book.observe(() => revision.value++)
    s.book.doc.on('update', () => bodyRevision.value++)
    s.awareness.on('change', () => {
      peers.value = [...s.awareness.getStates().entries()]
        .filter(([i, v]) => i !== s.awareness.clientID && v.user)
        .map(([, v]) => v.user)
    })
    favorites.value = new Set((await pref(prefKey('stars'))) ?? ['start'])
    expanded.value = new Set((await pref(prefKey('expanded'))) ?? ['notes'])
    recent.value = (await pref(prefKey('recent'))) || []
    wide.value = !!(await pref('wide'))
    dark.value = !!(await pref('dark'))
    const first = [location.hash.slice(6), ...recent.value.slice().reverse(), roots.value[0]?.id].find(
      (id) => visibleIds.value.has(id),
    )
    if (first) navigate(first, false)
    if (s.cloud && location.hash.startsWith('#page-') && !visibleIds.value.has(location.hash.slice(6)))
      notify(t('missing'))
    if (s instanceof TeamSpace)
      watch(s.catalogRevision, () => {
        if (active.value && !s.role(active.value) && !s.cloud.user.owner) {
          menu.value = ''
          modal.value = ''
          source.value = ''
          original.value = ''
          historyList.value = []
          active.value = ''
          notify(t('permissionChange'))
        }
        if (!active.value && roots.value[0] && !modal.value) navigate(roots.value[0].id)
      })
    if (team && !cloud && session.value.mode === 'cloud') openSharing(true)
    if (!location.hash && first) history.replaceState(null, '', '#page-' + first)
    snapshotTimer = window.setInterval(snapshot, 120000)
  } catch (e) {
    fatal.value = (e as Error).message
  }
}
watchEffect(() => {
  document.documentElement.lang = locale.value
  document.title = page.value ? titleOf(page.value) + ' · ' + t('appName') : t('appTitle')
})
watch(dark, (v) => {
  document.documentElement.classList.toggle('dark', v)
  void setPref('dark', v)
})
watch(wide, (v) => void setPref('wide', v))
onMounted(() => {
  window.addEventListener('resize', resize)
  window.addEventListener('keydown', keys)
  window.addEventListener('popstate', onPop)
  void boot()
})
onUnmounted(() => {
  window.removeEventListener('keydown', keys)
  window.removeEventListener('popstate', onPop)
  window.removeEventListener('resize', resize)
  clearInterval(snapshotTimer)
  space.value?.stop()
})
</script>
<template>
  <SignIn v-if="needsLogin" :session="session" :invitation="invitation" />
  <div class="boot" v-else-if="fatal || !space">
    <img src="/mark.svg" width="42" :alt="t('appName')" /><strong>{{
      errorText(fatal) || t('opening')
    }}</strong>
    <template v-if="fatal">
      <button class="button primary" @click="boot">{{ t('retry') }}</button>
      <button v-if="session.user" class="button" @click="needsLogin = true">
        {{ t('signInAgain') }}
      </button>
      <a href="/?local=1">{{ t('openLocal') }}</a>
      <LanguagePicker compact />
    </template>
  </div>
  <div v-else class="shell" :class="{ collapsed: !side, wide }" @pointerdown="menu = ''">
    <div v-if="small && side" class="side-overlay" @click="side = false" />
    <aside v-if="side" class="side">
      <div class="brandline">
        <button class="brand" @click.stop="popup('workspace', $event)">
          <img width="25" height="25" src="/mark.svg" :alt="t('appName')" /><strong class="truncate">{{
            workspaceName
          }}</strong
          ><ChevronDown :size="14" />
        </button>
        <button class="icon hide-side" :title="t('collapseSidebar')" @click="side = false">
          <ChevronsLeft />
        </button>
        <button class="icon" :title="t('newPage')" v-if="canCreate" @click="add()"><FilePlus2 /></button>
      </div>
      <div class="navigation">
        <button @click="show('search')"><Search />{{ t('search') }}<kbd>⌘ K</kbd></button>
        <button @click="show('recent')"><History />{{ t('recent') }}</button>
        <button @click="show('settings')"><Settings2 />{{ t('settings') }}</button>
      </div>
      <div class="pages">
        <template v-if="starred.length">
          <div class="category">{{ t('favorites') }}</div>
          <button class="shortcut" v-for="p in starred" :key="p.id" @click="navigate(p.id)">
            <span v-if="p.icon" class="tree-icon">{{ p.icon }}</span><FileText v-else /><span
              class="truncate"
              >{{ titleOf(p) }}</span
            >
          </button>
        </template>
        <div class="category">
          {{ space.cloud ? t('teamPages') : t('myPages')
          }}<button :title="t('addPage')" v-if="canCreate" class="icon" @click="add()"><Plus /></button>
        </div>
        <TreeItem
          v-for="p in roots"
          :key="p.id"
          :tree="tree"
          :node="p"
          :expanded="expanded"
          :active="active"
          :depth="0"
          :actions="actions"
          :can-write="canEdit"
          :can-create="canCreate"
        />
        <button class="addpage" v-if="canCreate" @click="add()"><Plus />{{ t('newPage') }}</button>
      </div>
      <div class="navigation bottom-nav">
        <button v-if="canCreate" @click="show('import')"><FolderInput />{{ t('import') }}</button>
        <button @click="show('trash')"><Trash2 />{{ t('trash') }}</button>
      </div>
      <button class="vault" @click="openSharing(true)">
        <LockKeyhole :size="16" />{{ space.cloud ? t('encrypted') : t('localEncrypted')
        }}<ChevronRight />
      </button>
    </aside>
    <main @dragover.capture="fileOver" @dragleave.capture="fileLeave" @drop.capture="fileDrop">
      <div class="page-drop" v-if="dropping" role="status">
        <span><ImagePlus />{{ page && editable ? t('drop') : t('switchToEditable') }}</span>
      </div>
      <header>
        <button class="icon" :title="t('toggleSidebar')" @click="side = !side"><PanelLeft /></button>
        <nav v-if="page">
          <template v-for="(d, i) in crumbs.slice(-3)" :key="d.id">
            <span v-if="i" class="slash-divider">/</span>
            <button @click="navigate(d.id)">
              <span v-if="d.icon" class="tree-icon">{{ d.icon }}</span><FileText v-else /><span
                class="truncate"
                >{{ titleOf(d) }}</span
              >
            </button>
          </template>
        </nav>
        <span class="spacer" />
        <div class="people" v-if="peers.length">
          <span v-for="(p, i) in peers.slice(0, 4)" :key="i" :title="displayLogin(p.name)">{{
            displayLogin(p.name)?.[0]
          }}</span>
        </div>
        <button
          class="sync"
          :class="{ danger: space.error.value }"
          @click="popup('sync', $event)"
          :title="stateText"
        >
          <AlertCircle v-if="space.error.value" /><CloudCheck v-else-if="space.cloud" /><CheckCircle2
            v-else
          />
          {{ stateText }}
        </button>
        <button
          v-if="page && editable"
          class="insert-image"
          :title="t('imageHint')"
          :aria-label="t('insertImage')"
          @mousedown.prevent
          @click="editor?.pickFiles()"
        >
          <ImagePlus /><span>{{ t('insertImage') }}</span>
        </button>
        <button class="share" @click="openSharing()"><Share2 />{{ t('share') }}</button>
        <button
          class="icon"
          v-if="page"
          :title="favorites.has(active) ? t('unfavorite') : t('favorite')"
          @click="favorite(active)"
        >
          <Star :class="{ star: favorites.has(active) }" />
        </button>
        <button class="icon" v-if="page" :title="t('more')" @click="popup('actions', $event)">
          <Ellipsis />
        </button>
      </header>
      <div class="scroll" ref="scroller" @scroll="menu = ''">
        <button v-if="migrated" class="backup-reminder" @click="openSharing(true)">
          <LockKeyhole :size="15" />{{ t('newRecovery') }} <ArrowRight :size="15" />
        </button>
        <template v-if="page">
          <div class="hero" v-if="page.cover">
            <Cover :theme="page.cover" />
            <button v-if="editable" class="change-cover" @click="popup('covers', $event)">
              {{ t('changeCover') }}
            </button>
          </div>
          <article
            :class="{ covered: !!page.cover }"
            :key="page.id + ':' + book().forPage(page.id).doc.clientID"
          >
            <button
              v-if="page.icon"
              class="emoji"
              :title="t('changeIcon')"
              :disabled="!editable"
              @click="popup('icons', $event)"
            >
              {{ page.icon }}
            </button>
            <div class="page-tools" v-if="editable && (!page.icon || !page.cover)">
              <button v-if="!page.icon" @click="popup('icons', $event)">
                <SmilePlus />{{ t('addIcon') }}
              </button>
              <button v-if="!page.cover" @click="setCover('mountain')">
                <Image />{{ t('addCover') }}
              </button>
            </div>
            <input
              class="heading"
              ref="title"
              :readonly="!editable"
              :aria-label="t('pageTitle')"
              :placeholder="t('untitled')"
              maxlength="200"
              :value="page.title"
              @input="rename(($event.target as HTMLInputElement).value)"
              @keydown.enter="titleEnter"
            />
            <DocumentEditor
              ref="editor"
              :space="space"
              :id="page.id"
              :name="space.cloud?.user.login || t('local')"
              @change="bodyRevision++"
              @message="notify"
              @navigate="navigate"
              @child="add(active)"
            />
            <div v-if="tree.get(page.id)?.length" class="children">
              <button v-for="d in tree.get(page.id)" :key="d.id" @click="navigate(d.id)">
                <span v-if="d.icon">{{ d.icon }}</span><FileText v-else /><span>{{ titleOf(d) }}</span>
              </button>
            </div>
            <button v-if="page.id === 'start' && canCreate" class="notion-cta" @click="show('import')">
              <span class="notion">N</span>{{ t('notion') }}<ArrowRight />
            </button>
          </article>
          <div v-if="outline.length > 1" class="outline">
            <div class="marks">
              <i
                v-for="h in outline.slice(0, 12)"
                :key="h.pos"
                :style="{ width: 25 - h.level * 3 + 'px' }"
              ></i>
            </div>
            <nav class="shadow">
              <small>{{ t('contents') }}</small><button
                v-for="h in outline"
                :key="h.pos"
                :style="{ paddingLeft: h.level * 8 + 'px' }"
                @click="editor?.jump(h.pos)"
              >
                {{ h.title }}
              </button>
            </nav>
          </div>
        </template>
        <div v-else class="boot">
          <BookOpen :size="38" />
          <h2>{{ space.cloud && !canManage ? t('nothingShared') : t('noPages') }}</h2>
          <p v-if="space.cloud && !canManage">{{ t('askAdmin') }}</p>
          <button class="button primary" v-if="canCreate" @click="add()">
            {{ t('newPage') }}</button><button class="button" @click="show('trash')">
            {{ t('viewTrash') }}
          </button>
        </div>
      </div>
      <button :title="t('help')" class="help" @click="show('help')">?</button>
    </main>
    <div
      v-if="menu"
      class="menu shadow flyout"
      ref="popover"
      :style="{ left: left + 'px', top: top + 'px' }"
      @pointerdown.stop
    >
      <template v-if="menu === 'actions'">
        <button @click="favorite(menuId)">
          <Star />{{ favorites.has(menuId) ? t('unfavorite') : t('addFavorite') }}
        </button>
        <button @click="copyLink(menuId)"><Link2 />{{ t('copyLink') }}</button>
        <button v-if="canCreate && canEdit(menuId)" @click="duplicate(menuId)">
          <Copy />{{ t('duplicate') }}
        </button>
        <button v-if="canEdit(menuId)" @click="show('move')"><FolderInput />{{ t('move') }}</button>
        <button v-if="canEdit(menuId) && book().get(menuId)?.parent" @click="move(menuId, '')">
          <ArrowRightToLine />{{ t('toRoot') }}
        </button>
        <hr />
        <button
          @click="
            () => {
              navigate(menuId)
              show('source')
            }
          "
        >
          <Code2 />{{ t('source') }}
        </button>
        <button
          @click="
            () => {
              navigate(menuId)
              show('history')
            }
          "
        >
          <History />{{ t('localHistory') }}
        </button>
        <button
          @click="
            () => {
              wide = !wide
              close()
            }
          "
        >
          <Maximize2 />{{ t('fullWidth') }}<Check v-if="wide" class="end" />
        </button>
        <hr />
        <button @click="exportAll"><Download />{{ t('exportMarkdown') }}</button>
        <button v-if="canEdit(menuId)" class="danger" @click="remove(menuId)">
          <Trash2 />{{ t('moveToTrash') }}
        </button>
      </template>
      <template v-if="menu === 'workspace'">
        <small>{{ t('appTitle') }}</small>
        <button @click="show('settings')"><Settings2 />{{ t('settings') }}</button>
        <a v-if="space.cloud" href="/?local=1"><HardDrive />{{ t('backLocal') }}</a>
        <button @click="openSharing(true)">
          <Share2 />{{ space.cloud ? t('team') : t('connectTeam') }}
        </button>
        <button @click="exportAll"><Download />{{ t('exportAll') }}</button>
        <button
          @click="
            () => {
              dark = !dark
              close()
            }
          "
        >
          <Sun v-if="dark" /><Moon v-else />{{ dark ? t('light') : t('dark') }}
        </button>
      </template>
      <template v-if="menu === 'sync'">
        <small>{{ errorText(space.error.value) || stateText }}</small>
        <p>
          {{ space.cloud ? t('cloudHint') : t('localHint') }}
        </p>
        <button
          v-if="space.cloud"
          @click="
            () => {
              w()
                .sync()
                .then(() => notify(t('syncComplete')))
                .catch((e) => notify(e.message))
              close()
            }
          "
        >
          <CloudCheck />{{ t('syncNow') }}
        </button>
        <button @click="exportAll"><Download />{{ t('exportBackup') }}</button>
      </template>
      <template v-if="menu === 'icons'"
        ><small>{{ t('pageIcon') }}</small>
        <div class="icons">
          <button v-for="icon in buttons" :key="icon" @click="setIcon(icon)">{{ icon }}</button>
        </div>
        <hr />
        <button @click="setIcon('')">{{ t('removeIcon') }}</button></template
      >
      <template v-if="menu === 'covers'">
        <small>{{ t('covers') }}</small><button
          v-for="(label, key) in { mountain: t('mountain'), forest: t('forest'), dusk: t('dusk') }"
          :key="key"
          @click="setCover(key)"
        >
          <i class="swatch" :class="key"></i>{{ label }}<Check class="end" v-if="page?.cover === key" />
        </button>
        <hr />
        <button @click="setCover('')">{{ t('removeCover') }}</button>
      </template>
    </div>
    <div v-if="modal" class="backdrop" @click.self="close">
      <section
        class="dialog shadow"
        role="dialog"
        aria-modal="true"
        :class="[modal, { large: modal === 'source' || modal === 'history' }]"
      >
        <button class="close icon" :title="t('close')" :disabled="busy" @click="close"><X /></button>
        <template v-if="modal === 'move'">
          <h2>{{ t('movePage', { title: titleOf(book().get(menuId)) }) }}</h2>
          <input class="text-field" :placeholder="t('findPage')" ref="searchInput" v-model="query" />
          <button class="result" @click="move(menuId, '')"><ArrowRightToLine />{{ t('root') }}</button>
          <button class="result" v-for="p in destinations" :key="p.id" @click="move(menuId, p.id)">
            <span>{{ p.icon || '📄' }}</span><span class="truncate">{{ titleOf(p) }}</span>
            <small v-if="p.parent" class="truncate">{{ titleOf(book().get(p.parent)) }}</small>
          </button>
        </template>
        <template v-if="modal === 'search'">
          <div class="search-box">
            <Search /><input
              :placeholder="t('searchHint')"
              ref="searchInput"
              v-model="query"
              @input="selected = 0"
              @keydown.down.prevent="searchMove(1)"
              @keydown.up.prevent="searchMove(-1)"
              @keydown.enter="!$event.isComposing && matches[selected] && navigate(matches[selected].id)"
            />
          </div>
          <small>{{ query ? t('results') : t('recent') }}</small>
          <button
            class="result"
            :class="{ highlight: selected === i }"
            v-for="(p, i) in matches"
            :key="p.id"
            @mousemove="selected = i"
            @click="navigate(p.id)"
          >
            <span v-if="p.icon">{{ p.icon }}</span><FileText v-else /><span class="truncate">{{
              titleOf(p)
            }}</span>
            <small v-if="p.parent" class="truncate">{{
              titleOf(book().get(p.parent))
            }}</small><CornerDownLeft v-if="selected === i" class="end" />
          </button>
          <p v-if="!matches.length">{{ t('noResults') }}</p>
        </template>
        <template v-if="modal === 'recent' || modal === 'trash'">
          <h2>{{ modal === 'recent' ? t('recent') : t('trash') }}</h2>
          <template v-if="modal === 'recent'">
            <button
              class="result"
              v-for="p in live
                .filter((p) => recent.includes(p.id))
                .sort((a, b) => recent.indexOf(b.id) - recent.indexOf(a.id))"
              :key="p.id"
              @click="navigate(p.id)"
            >
              {{ p.icon || '📄' }} {{ titleOf(p) }}
            </button>
          </template>
          <template v-else>
            <button
              class="result"
              :disabled="!canEdit(p.id)"
              v-for="p in pages.filter((p) => p.deleted)"
              :key="p.id"
              @click="undoDelete(p)"
            >
              {{ p.icon || '📄' }} {{ titleOf(p) }}<span class="spacer" /><RotateCcw />{{ t('restore') }}
            </button>
            <p v-if="!pages.some((p) => p.deleted)">{{ t('emptyTrash') }}</p>
          </template>
        </template>
        <template v-if="modal === 'settings'">
          <h2>{{ t('settings') }}</h2>
          <label
            >{{ t('workspaceName')
            }}<input
              v-model="name"
              class="text-field"
              :readonly="!canManage"
              maxlength="48"
              @keydown.enter="settings"
          /></label>
          <LanguagePicker />
          <button class="result" @click="dark = !dark">
            <Moon />{{ t('dark') }}<Check v-if="dark" class="end" />
          </button>
          <button class="result" @click="wide = !wide">
            <Maximize2 />{{ t('wide') }}<Check v-if="wide" class="end" />
          </button>
          <p>{{ t('keyHint') }}</p>
          <div class="pair">
            <button class="button" @click="openSharing(true)"><LockKeyhole />{{ t('sharing') }}</button
            ><button class="button primary end" @click="settings">{{ t('done') }}</button>
          </div>
        </template>
        <template v-if="modal === 'source'">
          <h2>{{ t('source') }}</h2>
          <textarea v-model="source" spellcheck="false" :readonly="!editable" />
          <div class="pair">
            <button class="button" @click="close">{{ t('cancel') }}</button><button
              v-if="editable"
              class="button primary end"
              @click="saveSource"
            >
              {{ t('applyChanges') }}
            </button>
          </div>
        </template>
        <template v-if="modal === 'history'">
          <h2>{{ t('localHistory') }}</h2>
          <p>{{ t('historyHint') }}</p>
          <template v-if="historyList.length">
            <select v-model="version">
              <option v-for="(v, i) in historyList" :key="v.at" :value="i">
                {{ new Date(v.at).toLocaleString(locale) }}
              </option>
            </select>
            <textarea readonly :value="historyList[version]?.body"></textarea>
            <button class="button primary" :disabled="!editable" @click="recoverVersion">
              {{ t('restoreVersion') }}
            </button>
          </template>
        </template>
        <template v-if="modal === 'help'">
          <h2>{{ t('help') }}</h2>
          <div
            class="result"
            v-for="(key, label) in {
              searchPages: '⌘ / Ctrl + K',
              quickSave: '⌘ / Ctrl + S',
              toggleSidebar: '⌘ / Ctrl + \\',
              insert: '/',
              bold: '⌘ / Ctrl + B',
              dismiss: 'Esc',
            }"
            :key="key"
          >
            {{ t(label) }}<kbd>{{ key }}</kbd>
          </div>
          <p>{{ t('editingHint') }}</p>
          <button class="button" @click="show('settings')"><Settings2 />{{ t('settings') }}</button>
        </template>
        <template v-if="modal === 'import'">
          <h2>{{ restore ? t('restoreArchive') : t('import') }}</h2>
          <template v-if="!report">
            <p v-if="!restore">
              {{ t('notionExport') }} <b>{{ t('notionFormat') }}</b>{{ t('notionHint') }}
            </p>
            <template v-else>
              <p>
                {{ t('restoreHint') }}
              </p>
              <input
                type="password"
                class="text-field"
                autocomplete="off"
                v-model="recovery"
                :placeholder="t('recoveryCode')"
              />
            </template>
            <input
              hidden
              ref="fileInput"
              type="file"
              accept=".zip,.md,.csv,.markdown"
              @change="importFile(($event.target as HTMLInputElement).files?.[0])"
            />
            <button
              class="dropzone"
              :class="{ over: dragOver }"
              :disabled="busy"
              @click="fileInput?.click()"
              @dragover.prevent="dragOver = true"
              @dragleave="dragOver = false"
              @drop.prevent="importFile($event.dataTransfer?.files[0])"
            >
              <LoaderCircle v-if="busy" class="spin" /><FileArchive v-else />
              <strong>{{ busy ? t('parsing') : restore ? t('chooseData') : t('chooseExport') }}</strong>
              <small>{{ t('dragFile') }}{{ restore ? '' : t('formats') }}</small>
            </button>
            <p v-if="!restore">{{ t('importHint') }}{{ space.cloud ? t('teamLimit') : '' }}</p>
            <button
              class="subtle"
              :disabled="busy"
              @click="
                () => {
                  restore = !restore
                  issue = ''
                }
              "
            >
              {{ restore ? t('backNotion') : t('restoreGitHub') }}
            </button>
          </template>
          <template v-else>
            <p>{{ t('importSummary', { count: report.count, assets: report.assets }) }}</p>
            <ul>
              <li v-for="v in report.warnings" :key="v">{{ errorText(v) }}</li>
            </ul>
            <button class="button primary" @click="navigate(report.first)">
              {{ t('openResults') }}
            </button>
          </template>
        </template>
        <Sharing
          v-if="modal === 'share'"
          :space="space"
          :session="session"
          :waiting="waiting"
          :page-id="active"
          :current-page="page"
          :team-tab="shareTeam"
          @backup="recoverySaved"
          @message="notify"
          @close="close"
        />
        <p v-if="issue" class="danger" role="alert">{{ errorText(issue) }}</p>
      </section>
    </div>
    <div class="toast shadow" v-if="msg" role="status">{{ errorText(msg) }}</div>
  </div>
</template>
