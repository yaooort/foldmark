<script setup lang="ts">
import { ref, shallowRef, computed, nextTick, watch, onMounted, onUnmounted } from 'vue'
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
const migrated = ref(false)
async function recoverySaved() {
  await setPref('recovery-notice:' + w().epoch, true)
  migrated.value = false
}
function openSharing(team = false) {
  shareTeam.value = team
  show('share')
}
const titleOf = (p?: Page) => p?.title || '未命名'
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
  return space.value?.book.settings.get('name') || (space.value?.cloud ? '团队工作空间' : '我的工作空间')
})
const stateText = computed(() => {
  const s = space.value
  if (!s) return ''
  if (s.error.value) return '保存异常'
  if (!s.saved.value) return '正在保存'
  if (!s.cloud) return '已保存到本机'
  if (!s.connected.value) return '离线 · 本机保存'
  if (s.pending.value) return '等待同步'
  return page.value && !editable.value ? '只读' : '已同步'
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
  if (
    modal.value === 'source' &&
    source.value !== original.value &&
    !confirm('放弃 Markdown 源码修改？')
  )
    return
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
  if (type === 'settings') name.value = workspaceName.value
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
      .catch(() => notify('本地历史记录保存失败'))
}
function navigate(id: string, remember = true) {
  const entry = live.value.find((p) => p.id === id)
  if (!entry) {
    notify('页面不存在、已移到回收站或你没有查看权限')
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
    notify('已移动页面')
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
  notify('页面已移到回收站')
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
  if (canManage.value) book().settings.set('name', name.value.trim() || '我的工作空间')
  close()
}
function saveSource() {
  if (!editable.value) return
  if (original.value !== book().markdown(active.value)) {
    issue.value = '原文已被其他人修改，请先复制你的改动，重新打开源码再合并。'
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
  if (!historyList.value[version.value] || !confirm('用该版本替换当前正文？')) return
  snapshot()
  book().setBody(active.value, historyList.value[version.value].body)
  close()
}
function exportAll() {
  download('Foldmark-' + new Date().toISOString().slice(0, 10) + '.zip', exportZip(book()))
  menu.value = ''
  notify('已导出 Markdown 和附件，请妥善保管明文文件')
}
async function copyLink(id: string) {
  try {
    await navigator.clipboard.writeText(
      location.origin + location.pathname + (w().cloud ? '?cloud=1' : '?local=1') + '#page-' + id,
    )
    notify(w().cloud ? '已复制链接，仅此页面的获准成员可查看' : '本机页面链接已复制，仅当前浏览器可访问')
  } catch {
    notify('浏览器未授权剪贴板')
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
    notify('请在可编辑的页面插入图片或附件')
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
      file = new File([Uint8Array.from(bytes)], '恢复.zip')
    }
    const result = await importNotion(book(), file, '', !!w().cloud)
    await w().flush()
    if (!w().saved.value) throw Error('浏览器本地保存失败，请勿关闭此页，先导出备份')
    report.value = result
    expanded.value.add(result.first)
    if (!result.warnings.length) {
      navigate(result.first)
      notify('已导入 ' + result.count + ' 篇文档，' + result.assets + ' 个附件')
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
      notify('此页面不存在或你没有查看权限')
    if (s instanceof TeamSpace)
      watch(s.catalogRevision, () => {
        if (active.value && !s.role(active.value) && !s.cloud.user.owner) {
          menu.value = ''
          modal.value = ''
          source.value = ''
          original.value = ''
          historyList.value = []
          active.value = ''
          notify('此页面的访问权限已变更')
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
watch(
  () => page.value?.title,
  () => {
    document.title = titleOf(page.value) + ' · 叠页'
  },
)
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
    <img src="/mark.svg" width="42" alt="叠页" /><strong>{{ fatal || '正在打开工作空间…' }}</strong>
    <template v-if="fatal">
      <button class="button primary" @click="boot">重试连接</button>
      <button v-if="session.user" class="button" @click="needsLogin = true">重新登录</button>
      <a href="/?local=1">打开本机工作空间</a>
    </template>
  </div>
  <div v-else class="shell" :class="{ collapsed: !side, wide }" @pointerdown="menu = ''">
    <div v-if="small && side" class="side-overlay" @click="side = false" />
    <aside v-if="side" class="side">
      <div class="brandline">
        <button class="brand" @click.stop="popup('workspace', $event)">
          <img width="25" height="25" src="/mark.svg" alt="叠页" /><strong class="truncate">{{
            workspaceName
          }}</strong
          ><ChevronDown :size="14" />
        </button>
        <button class="icon hide-side" title="收起侧栏" @click="side = false"><ChevronsLeft /></button>
        <button class="icon" title="新建页面" v-if="canCreate" @click="add()"><FilePlus2 /></button>
      </div>
      <div class="navigation">
        <button @click="show('search')"><Search />搜索<kbd>⌘ K</kbd></button>
        <button @click="show('recent')"><History />最近访问</button>
        <button @click="show('settings')"><Settings2 />工作空间设置</button>
      </div>
      <div class="pages">
        <template v-if="starred.length">
          <div class="category">收藏</div>
          <button class="shortcut" v-for="p in starred" :key="p.id" @click="navigate(p.id)">
            <span v-if="p.icon" class="tree-icon">{{ p.icon }}</span><FileText v-else /><span
              class="truncate"
              >{{ titleOf(p) }}</span
            >
          </button>
        </template>
        <div class="category">
          {{ space.cloud ? '团队页面' : '我的页面'
          }}<button title="添加页面" v-if="canCreate" class="icon" @click="add()"><Plus /></button>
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
        <button class="addpage" v-if="canCreate" @click="add()"><Plus />新建页面</button>
      </div>
      <div class="navigation bottom-nav">
        <button v-if="canCreate" @click="show('import')"><FolderInput />导入文档</button>
        <button @click="show('trash')"><Trash2 />回收站</button>
      </div>
      <button class="vault" @click="openSharing(true)">
        <LockKeyhole :size="16" />{{ space.cloud ? '端到端加密' : '本机加密存储' }}<ChevronRight />
      </button>
    </aside>
    <main @dragover.capture="fileOver" @dragleave.capture="fileLeave" @drop.capture="fileDrop">
      <div class="page-drop" v-if="dropping" role="status">
        <span
          ><ImagePlus />{{
            page && editable ? '松开鼠标，插入图片或附件' : '请切换到可编辑的页面'
          }}</span
        >
      </div>
      <header>
        <button class="icon" title="切换侧栏" @click="side = !side"><PanelLeft /></button>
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
          <span v-for="(p, i) in peers.slice(0, 4)" :key="i" :title="p.name">{{ p.name?.[0] }}</span>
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
          title="插入图片，也可以直接拖入或粘贴截图"
          aria-label="插入图片"
          @mousedown.prevent
          @click="editor?.pickFiles()"
        >
          <ImagePlus /><span>插入图片</span>
        </button>
        <button class="share" @click="openSharing()"><Share2 />共享</button>
        <button
          class="icon"
          v-if="page"
          :title="favorites.has(active) ? '取消收藏' : '收藏页面'"
          @click="favorite(active)"
        >
          <Star :class="{ star: favorites.has(active) }" />
        </button>
        <button class="icon" v-if="page" title="更多操作" @click="popup('actions', $event)">
          <Ellipsis />
        </button>
      </header>
      <div class="scroll" ref="scroller" @scroll="menu = ''">
        <button v-if="migrated" class="backup-reminder" @click="openSharing(true)">
          <LockKeyhole :size="15" />已启用逐页加密，请保存新版恢复码 <ArrowRight :size="15" />
        </button>
        <template v-if="page">
          <div class="hero" v-if="page.cover">
            <Cover :theme="page.cover" />
            <button v-if="editable" class="change-cover" @click="popup('covers', $event)">
              更换封面
            </button>
          </div>
          <article
            :class="{ covered: !!page.cover }"
            :key="page.id + ':' + book().forPage(page.id).doc.clientID"
          >
            <button
              v-if="page.icon"
              class="emoji"
              title="更改图标"
              :disabled="!editable"
              @click="popup('icons', $event)"
            >
              {{ page.icon }}
            </button>
            <div class="page-tools" v-if="editable && (!page.icon || !page.cover)">
              <button v-if="!page.icon" @click="popup('icons', $event)"><SmilePlus />添加图标</button>
              <button v-if="!page.cover" @click="setCover('mountain')"><Image />添加封面</button>
            </div>
            <input
              class="heading"
              ref="title"
              :readonly="!editable"
              aria-label="页面标题"
              placeholder="未命名"
              maxlength="200"
              :value="page.title"
              @input="rename(($event.target as HTMLInputElement).value)"
              @keydown.enter="titleEnter"
            />
            <DocumentEditor
              ref="editor"
              :space="space"
              :id="page.id"
              :name="space.cloud?.user.login || '本机'"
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
              <span class="notion">N</span>从 Notion 导入<ArrowRight />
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
              <small>本页目录</small
              ><button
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
          <h2>{{ space.cloud && !canManage ? '暂时没有与你共享的页面' : '这里还没有页面' }}</h2>
          <p v-if="space.cloud && !canManage">请联系管理员为你开放具体页面。</p>
          <button class="button primary" v-if="canCreate" @click="add()">新建页面</button
          ><button class="button" @click="show('trash')">查看回收站</button>
        </div>
      </div>
      <button title="帮助与快捷键" class="help" @click="show('help')">?</button>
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
          <Star />{{ favorites.has(menuId) ? '取消收藏' : '添加到收藏' }}
        </button>
        <button @click="copyLink(menuId)"><Link2 />复制页面链接</button>
        <button v-if="canCreate && canEdit(menuId)" @click="duplicate(menuId)"><Copy />创建副本</button>
        <button v-if="canEdit(menuId)" @click="show('move')"><FolderInput />移动到…</button>
        <button v-if="canEdit(menuId) && book().get(menuId)?.parent" @click="move(menuId, '')">
          <ArrowRightToLine />移至顶层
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
          <Code2 />Markdown 源码
        </button>
        <button
          @click="
            () => {
              navigate(menuId)
              show('history')
            }
          "
        >
          <History />本机历史版本
        </button>
        <button
          @click="
            () => {
              wide = !wide
              close()
            }
          "
        >
          <Maximize2 />全宽显示<Check v-if="wide" class="end" />
        </button>
        <hr />
        <button @click="exportAll"><Download />导出全部 Markdown</button>
        <button v-if="canEdit(menuId)" class="danger" @click="remove(menuId)">
          <Trash2 />移到回收站
        </button>
      </template>
      <template v-if="menu === 'workspace'">
        <small>叠页 · Foldmark</small>
        <button @click="show('settings')"><Settings2 />工作空间设置</button>
        <a v-if="space.cloud" href="/?local=1"><HardDrive />返回本机空间</a>
        <button @click="openSharing(true)">
          <Share2 />{{ space.cloud ? '团队与设备' : '连接团队空间' }}
        </button>
        <button @click="exportAll"><Download />导出全部文档</button>
        <button
          @click="
            () => {
              dark = !dark
              close()
            }
          "
        >
          <Sun v-if="dark" /><Moon v-else />{{ dark ? '浅色模式' : '深色模式' }}
        </button>
      </template>
      <template v-if="menu === 'sync'">
        <small>{{ space.error.value || stateText }}</small>
        <p>
          {{
            space.cloud
              ? '本机即时加密保存，约每 10 秒同步变更。'
              : '仅此浏览器可用。清除网站数据前请先导出备份。'
          }}
        </p>
        <button
          v-if="space.cloud"
          @click="
            () => {
              w()
                .sync()
                .then(() => notify('同步完成'))
                .catch((e) => notify(e.message))
              close()
            }
          "
        >
          <CloudCheck />立即同步
        </button>
        <button @click="exportAll"><Download />导出备份</button>
      </template>
      <template v-if="menu === 'icons'"
        ><small>页面图标</small>
        <div class="icons">
          <button v-for="icon in buttons" :key="icon" @click="setIcon(icon)">{{ icon }}</button>
        </div>
        <hr />
        <button @click="setIcon('')">移除图标</button></template
      >
      <template v-if="menu === 'covers'">
        <small>封面风景</small
        ><button
          v-for="(label, key) in { mountain: '秋日山水', forest: '林间晨雾', dusk: '暮色群山' }"
          :key="key"
          @click="setCover(key)"
        >
          <i class="swatch" :class="key"></i>{{ label }}<Check class="end" v-if="page?.cover === key" />
        </button>
        <hr />
        <button @click="setCover('')">移除封面</button>
      </template>
    </div>
    <div v-if="modal" class="backdrop" @click.self="close">
      <section
        class="dialog shadow"
        role="dialog"
        aria-modal="true"
        :class="[modal, { large: modal === 'source' || modal === 'history' }]"
      >
        <button class="close icon" title="关闭" :disabled="busy" @click="close"><X /></button>
        <template v-if="modal === 'move'">
          <h2>移动「{{ titleOf(book().get(menuId)) }}」到</h2>
          <input class="text-field" placeholder="查找目标页面…" ref="searchInput" v-model="query" />
          <button class="result" @click="move(menuId, '')"><ArrowRightToLine />工作空间顶层</button>
          <button class="result" v-for="p in destinations" :key="p.id" @click="move(menuId, p.id)">
            <span>{{ p.icon || '📄' }}</span><span class="truncate">{{ titleOf(p) }}</span>
            <small v-if="p.parent" class="truncate">{{ titleOf(book().get(p.parent)) }}</small>
          </button>
        </template>
        <template v-if="modal === 'search'">
          <div class="search-box">
            <Search /><input
              placeholder="搜索页面标题和正文…"
              ref="searchInput"
              v-model="query"
              @input="selected = 0"
              @keydown.down.prevent="searchMove(1)"
              @keydown.up.prevent="searchMove(-1)"
              @keydown.enter="!$event.isComposing && matches[selected] && navigate(matches[selected].id)"
            />
          </div>
          <small>{{ query ? '搜索结果' : '最近访问' }}</small>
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
          <p v-if="!matches.length">没有找到匹配页面</p>
        </template>
        <template v-if="modal === 'recent' || modal === 'trash'">
          <h2>{{ modal === 'recent' ? '最近访问' : '回收站' }}</h2>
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
              {{ p.icon || '📄' }} {{ titleOf(p) }}<span class="spacer" /><RotateCcw />恢复
            </button>
            <p v-if="!pages.some((p) => p.deleted)">回收站是空的</p>
          </template>
        </template>
        <template v-if="modal === 'settings'">
          <h2>工作空间设置</h2>
          <label
            >工作空间名称<input
              v-model="name"
              class="text-field"
              :readonly="!canManage"
              maxlength="48"
              @keydown.enter="settings"
          /></label>
          <button class="result" @click="dark = !dark">
            <Moon />深色模式<Check v-if="dark" class="end" />
          </button>
          <button class="result" @click="wide = !wide">
            <Maximize2 />全宽页面<Check v-if="wide" class="end" />
          </button>
          <p>本地文档密钥由当前浏览器保管。请使用个人浏览器账户，并定期导出。</p>
          <div class="pair">
            <button class="button" @click="openSharing(true)"><LockKeyhole />共享与隐私</button
            ><button class="button primary end" @click="settings">完成</button>
          </div>
        </template>
        <template v-if="modal === 'source'">
          <h2>Markdown 源码</h2>
          <textarea v-model="source" spellcheck="false" :readonly="!editable" />
          <div class="pair">
            <button class="button" @click="close">取消</button
            ><button v-if="editable" class="button primary end" @click="saveSource">应用修改</button>
          </div>
        </template>
        <template v-if="modal === 'history'">
          <h2>本机历史版本</h2>
          <p>切换页面、按下 ⌘ / Ctrl + S 或每隔两分钟保存正文，最多保留 20 版。</p>
          <template v-if="historyList.length">
            <select v-model="version">
              <option v-for="(v, i) in historyList" :key="v.at" :value="i">
                {{ new Date(v.at).toLocaleString() }}
              </option>
            </select>
            <textarea readonly :value="historyList[version]?.body"></textarea>
            <button class="button primary" :disabled="!editable" @click="recoverVersion">
              恢复此版本
            </button>
          </template>
        </template>
        <template v-if="modal === 'help'">
          <h2>帮助与快捷键</h2>
          <div
            class="result"
            v-for="(key, label) in {
              搜索页面: '⌘ / Ctrl + K',
              快速保存: '⌘ / Ctrl + S',
              切换侧栏: '⌘ / Ctrl + \\',
              插入内容: '/',
              加粗: '⌘ / Ctrl + B',
              关闭浮层: 'Esc',
            }"
            :key="key"
          >
            {{ label }}<kbd>{{ key }}</kbd>
          </div>
          <p>选中文字后编辑格式。将页面拖到另一页面上即可嵌套，拖至页面顶部边缘即可排序。</p>
          <button class="button" @click="show('settings')"><Settings2 />工作空间设置</button>
        </template>
        <template v-if="modal === 'import'">
          <h2>{{ restore ? '恢复加密归档' : '导入文档' }}</h2>
          <template v-if="!report">
            <p v-if="!restore">
              在 Notion 中导出 <b>Markdown 和 CSV</b>，勾选子页面和附件。选择导出的 ZIP
              文件后自动迁移到当前工作空间。
            </p>
            <template v-else>
              <p>
                输入管理员保存的恢复码，选择从 GitHub 下载的数据仓库 ZIP。解密在此浏览器中完成，将以
                Markdown 副本导入。
              </p>
              <input
                type="password"
                class="text-field"
                autocomplete="off"
                v-model="recovery"
                placeholder="恢复码"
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
              <strong>{{
                busy ? '正在本机解析…' : restore ? '选择数据仓库 ZIP' : '选择 Notion 导出 ZIP'
              }}</strong>
              <small>或将文件拖放到这里{{ restore ? '' : ' · 也支持 .md 和 .csv' }}</small>
            </button>
            <p v-if="!restore">
              数据库转成普通表格。评论、权限和历史版本不会随 Markdown 导出。单个附件上限 4 MB。{{
                space.cloud ? '团队空间每次可导入压缩后不超过 4.8 MB 的内容。' : ''
              }}
            </p>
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
              {{ restore ? '返回 Notion 导入' : '从加密 GitHub 归档恢复' }}
            </button>
          </template>
          <template v-else>
            <p>已导入 {{ report.count }} 篇文档和 {{ report.assets }} 个附件。</p>
            <ul>
              <li v-for="v in report.warnings" :key="v">{{ v }}</li>
            </ul>
            <button class="button primary" @click="navigate(report.first)">打开导入结果</button>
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
        <p v-if="issue" class="danger" role="alert">{{ issue }}</p>
      </section>
    </div>
    <div class="toast shadow" v-if="msg" role="status">{{ msg }}</div>
  </div>
</template>
