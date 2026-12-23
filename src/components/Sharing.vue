<script setup lang="ts">
import { ref, onMounted, computed } from 'vue'
import {
  LockKeyhole,
  Clipboard,
  LogIn,
  ShieldCheck,
  Users,
  RefreshCw,
  ArrowUpRight,
  Check,
  FileLock2,
  Link2,
  UserPlus,
} from '@lucide/vue'
import type { Workspace } from '../core/sync'
import { TeamSpace } from '../core/team'
import type { Page } from '../core/book'
import type { Access } from '../core/library'
import { Cloud, type Member, type Status, type Session } from '../core/cloud'
import { exportKey } from '../core/crypto'
import { setPref } from '../core/storage'
const props = defineProps<{
  space: Workspace | TeamSpace
  session: Session
  waiting?: Cloud
  pageId: string
  currentPage?: Page
  teamTab: boolean
}>()
const emit = defineEmits<{ message: [t: string]; close: []; backup: [] }>()
const team = props.space instanceof TeamSpace ? props.space : undefined
const teamTab = ref(props.teamTab || !team || !props.pageId)
const page = computed(() => props.currentPage)
const choice = ref<Record<string, 'none' | 'editor' | 'viewer'>>({})
const cloud = computed(() => props.space.cloud || props.waiting)
const status = ref<Status>()
const busy = ref(false),
  error = ref(''),
  recovery = ref(''),
  copied = ref(false)
const role = ref<'viewer' | 'editor'>('viewer')
const verifying = ref<Member>()
const url = location.origin + '/?cloud=1'
const nickname = ref(''),
  inviteURL = ref('')
const members = computed(
  () => status.value?.members.filter((m) => m.role !== 'pending' && m.role !== 'owner') ?? [],
)
const assigned = (id: string) =>
  status.value?.permissions.find((g) => g.page === props.pageId && g.device === id)?.role ?? 'none'
const changed = computed(() => members.value.some((m) => choice.value[m.id] !== assigned(m.id)))
async function applyPermissions() {
  if (!status.value || !team || !page.value) return
  const grants: Access[] = []
  for (const member of members.value) {
    const access = choice.value[member.id]
    if (access && access !== 'none') grants.push({ device: member.id, page: props.pageId, role: access })
  }
  await team.share(props.pageId, grants, status.value)
  await reload()
  emit('message', '已更新此页权限并更换页面密钥')
}
function switchTab(next: boolean) {
  if (busy.value) return
  if (next && changed.value && !confirm('放弃未保存的页面权限？')) return
  teamTab.value = next
  recovery.value = ''
  error.value = ''
  if (!next) void run(reload)
}
async function invite() {
  const { code } = await cloud.value!.post<{ code: string }>('invite', { login: nickname.value })
  inviteURL.value = url + '#join-' + code
  await reload()
}
async function cancelInvite(uid: string) {
  await cloud.value!.post('cancel-invite', { uid })
  inviteURL.value = ''
  await reload()
}
async function run(action: () => Promise<unknown>) {
  error.value = ''
  busy.value = true
  try {
    await action()
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    busy.value = false
  }
}
const reload = async () => {
  if (team && !teamTab.value && team.cloud.role === 'owner' && (!team.saved.value || team.pending.value))
    await team.sync()
  status.value = await cloud.value!.status()
  choice.value = Object.fromEntries(members.value.map((m) => [m.id, assigned(m.id)]))
}
onMounted(() => {
  if (props.space.cloud) void run(reload)
})
async function copy(text: string) {
  await navigator.clipboard.writeText(text)
  copied.value = true
  setTimeout(() => (copied.value = false), 1800)
}
async function activate() {
  await props.space.flush()
  if (cloud.value && !cloud.value.epoch && cloud.value.user.owner) await cloud.value.init()
  location.assign('/?cloud=1')
}
async function revoke(peer: Member) {
  const c = cloud.value!
  if (
    !confirm(
      peer.role === 'pending'
        ? '拒绝此设备申请？'
        : peer.role === 'owner'
          ? '移除此管理员设备并更换全部密钥？请先让团队同步，完成后重新保存恢复码。'
          : '移除此设备并更换它能访问的页面密钥？已下载的内容仍可被读取。',
    )
  )
    return
  if (team) await team.revoke(peer)
  else if ('cursor' in props.space)
    await c.revoke(peer.id, status.value!.members, props.space.book.doc, props.space.cursor)
  if (peer.role === 'owner') location.reload()
  else await reload()
}
async function approve() {
  await cloud.value!.approve(verifying.value!, role.value)
  role.value = 'viewer'
  verifying.value = undefined
  await reload()
}
async function logout() {
  if (
    cloud.value &&
    !cloud.value.user.owner &&
    !confirm('退出后需要管理员重新邀请和授权。确认退出登录？')
  )
    return
  await props.space.sync()
  const res = await fetch('/api/logout', { method: 'POST' })
  if (!res.ok) throw Error('无法退出登录')
  await setPref('user', null)
  location.assign('/')
}
function finishBackup() {
  recovery.value = ''
  emit('backup')
}
</script>
<template>
  <section class="sharing">
    <div v-if="team && pageId" class="sharing-tabs">
      <button :class="{ selected: !teamTab }" :aria-pressed="!teamTab" @click="switchTab(false)">
        <FileLock2 />页面权限
      </button>
      <button :class="{ selected: teamTab }" :aria-pressed="teamTab" @click="switchTab(true)">
        <Users />团队与设备
      </button>
    </div>
    <h2 v-else>共享工作空间</h2>
    <template v-if="team && !teamTab">
      <div class="page-label">
        <span>{{ page?.icon || '📄' }}</span>
        <strong class="truncate">{{ page?.title || '未命名' }}</strong>
        <button class="icon" title="刷新页面权限" :disabled="busy" @click="run(reload)">
          <RefreshCw />
        </button>
      </div>
      <div class="notice">
        <LockKeyhole />此页独立加密。只有管理员和获准成员能访问，子页面需单独分享。
      </div>
      <template v-if="cloud?.role === 'owner'">
        <div class="access-row">
          <span class="access-avatar">我</span><strong class="truncate">你 · 管理员</strong
          ><small>完全访问</small>
        </div>
        <div class="access-row" v-for="person in members" :key="person.id">
          <span class="access-avatar">{{ person.login.slice(0, 1) }}</span>
          <div class="truncate">
            <strong>{{ person.login }}</strong><small>{{ person.id.slice(0, 10) }}</small>
          </div>
          <select
            :disabled="busy"
            v-model="choice[person.id]"
            :aria-label="person.login + ' 的页面权限'"
          >
            <option value="none">不可访问</option>
            <option value="viewer">可查看</option>
            <option value="editor">可编辑</option>
          </select>
        </div>
        <button class="invite-person" @click="switchTab(true)"><UserPlus />邀请成员或核对设备</button>
        <p v-if="changed">保存时会更换本页密钥。已下载的内容无法收回，请先让协作者同步修改。</p>
      </template>
      <p v-else>
        你对此页拥有{{ team.canEdit(pageId) ? '编辑' : '查看' }}权限。需要调整时请联系管理员。
      </p>
      <div class="pair">
        <button class="button" :disabled="busy" @click="run(() => copy(url + '#page-' + pageId))">
          <Check v-if="copied" /><Link2 v-else />{{ copied ? '已复制' : '复制页面链接' }}
        </button>
        <button
          v-if="cloud?.role === 'owner' && members.length"
          class="button primary end"
          :disabled="busy || !changed"
          @click="run(applyPermissions)"
        >
          保存权限
        </button>
      </div>
      <small>链接仅用于定位页面，转发不会授予权限。</small>
    </template>
    <template v-else-if="!space.cloud">
      <div class="notice"><LockKeyhole />当前文档仅保存在本机浏览器，未上传至云端。</div>
      <template v-if="session.mode === 'local'">
        <p>此站点运行在本地模式。部署协作服务并配置登录后，可邀请成员一起编辑。</p>
        <div class="pair">
          <a
            class="button primary"
            href="https://github.com/yaooort/foldmark#部署云端协作"
            target="_blank"
            rel="noreferrer"
            >查看配置说明 <ArrowUpRight /></a
          ><button class="button" @click="emit('close')">知道了</button>
        </div>
      </template>
      <a v-else-if="!session.user" class="button primary" href="/?cloud=1"><LogIn />登录团队空间</a>
      <template v-else-if="waiting">
        <div v-if="waiting.user.owner && !waiting.epoch">
          <p>已验证管理员。新建独立的团队工作空间后，可以在团队空间中导入文档。本机笔记会保留在原处。</p>
          <button class="button primary" :disabled="busy" @click="run(activate)">
            创建加密团队空间
          </button>
        </div>
        <template v-else>
          <p>已向管理员申请访问。请通过可信渠道核对以下设备指纹，再让管理员授权。</p>
          <code class="fingerprint">{{ waiting.dev.id }}</code>
          <button class="button" @click="run(activate)"><RefreshCw />检查授权</button>
        </template>
        <button class="button" @click="run(logout)">退出登录</button>
      </template>
      <button v-else class="button primary" @click="run(activate)">进入团队工作空间</button>
    </template>
    <template v-else-if="cloud">
      <div class="notice">
        <ShieldCheck />端到端加密 · {{ cloud.user.login }}
        {{
          cloud.user.login === '管理员'
            ? ''
            : cloud.role === 'owner'
              ? '· 管理员'
              : cloud.role === 'viewer'
                ? '· 成员'
                : '· 可新建页面'
        }}
      </div>
      <template v-if="cloud.role === 'owner'">
        <h3>邀请成员</h3>
        <p>仅限邀请加入，每个链接限一台设备。核对指纹后，成员仍需在「页面权限」中逐篇授权。</p>
        <template v-if="session.codes">
          <div class="copyline">
            <input
              v-model="nickname"
              placeholder="成员昵称"
              maxlength="24"
              @input="inviteURL = ''"
              @keydown.enter="!busy && run(invite)"
            /><button class="button" :disabled="busy || !nickname.trim()" @click="run(invite)">
              生成邀请链接
            </button>
          </div>
          <template v-if="inviteURL">
            <p>链接 24 小时内有效，仅可使用一次。请私下发给该成员。</p>
            <div class="copyline">
              <input readonly :value="inviteURL" /><button
                class="button"
                @click="run(() => copy(inviteURL))"
              >
                <Check v-if="copied" /><Clipboard v-else />复制
              </button>
            </div>
          </template>
        </template>
        <div v-for="ticket of status?.invitations" :key="ticket.uid" class="member">
          <Users />{{ ticket.login }}
          <small>{{ new Date(ticket.exp).toLocaleString() }} 到期</small>
          <span class="spacer" />
          <button class="button danger" :disabled="busy" @click="run(() => cancelInvite(ticket.uid))">
            取消邀请
          </button>
        </div>
        <div class="line">
          <h3>设备授权</h3>
          <button class="icon" title="刷新" @click="run(reload)"><RefreshCw /></button>
        </div>
        <div v-for="d of status?.members" :key="d.id" class="member">
          <Users />{{ d.login }}
          <small
            >{{ d.id.slice(0, 10) }} ·
            {{ { owner: '管理员', pending: '待授权', viewer: '成员', editor: '可新建' }[d.role] }}</small
          >
          <span class="spacer" />
          <small v-if="d.id === cloud.dev.id">此设备</small>
          <template v-else>
            <button v-if="d.role === 'pending'" class="button" @click="verifying = d">核对</button>
            <button class="button danger" :disabled="busy" @click="run(() => revoke(d))">
              {{ d.role === 'pending' ? '拒绝' : '移除' }}
            </button>
          </template>
        </div>
        <div v-if="verifying" class="verify">
          <strong>核对 {{ verifying.login }} 的完整指纹</strong>
          <code class="fingerprint">{{ verifying.id }}</code>
          <div class="pair">
            <select v-if="verifying.uid !== cloud.user.uid" v-model="role" aria-label="新建页面权限">
              <option value="viewer">仅限获准页面</option>
              <option value="editor">允许新建自己的页面</option>
            </select>
            <strong v-else>管理员设备，可访问全部页面</strong>
            <button class="button primary" :disabled="busy" @click="run(approve)">核对一致，授权</button>
          </div>
        </div>
        <h3>GitHub 私有仓库</h3>
        <p>
          {{
            status?.error ||
            (status?.github
              ? status.archived
                ? '上次归档 ' + new Date(status.archived).toLocaleString()
                : '等待首次归档'
              : '未配置私有仓库归档')
          }}
        </p>
        <div class="pair">
          <button
            v-if="status?.github"
            :disabled="busy"
            class="button"
            @click="
              run(async () => {
                await space.sync()
                await cloud!.post('archive', {})
                await reload()
              })
            "
          >
            立即归档
          </button>
          <button
            class="button"
            @click="
              run(async () => {
                recovery = recovery ? '' : cloud!.epoch + '.' + (await exportKey(space.key))
              })
            "
          >
            {{ recovery ? '隐藏恢复码' : '显示恢复码' }}
          </button>
        </div>
        <template v-if="recovery"
          ><p class="danger">新版恢复码可解密全部页面，请离线保管。保留旧恢复码以读取旧版归档。</p>
          <code class="fingerprint">{{ recovery }}</code>
          <button class="button" @click="finishBackup">已离线保存，隐藏恢复码</button></template
        >
      </template>
      <p>本机指纹 {{ cloud.dev.id.slice(0, 16) }}</p>
      <button class="button" @click="run(logout)">退出本机登录</button>
    </template>
    <p class="danger" v-if="error">{{ error }}</p>
  </section>
</template>
