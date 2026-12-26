<script setup lang="ts">
import { t, locale, language, displayLogin, errorText } from '../i18n'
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
  emit('message', t('permissionsSaved'))
}
function switchTab(next: boolean) {
  if (busy.value) return
  if (next && changed.value && !confirm(t('discardPermissions'))) return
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
        ? t('denyDevice')
        : peer.role === 'owner'
          ? t('removeAdmin')
          : t('removeMember'),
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
  if (cloud.value && !cloud.value.user.owner && !confirm(t('confirmLogout'))) return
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
        <FileLock2 />{{ t('permissions') }}
      </button>
      <button :class="{ selected: teamTab }" :aria-pressed="teamTab" @click="switchTab(true)">
        <Users />{{ t('team') }}
      </button>
    </div>
    <h2 v-else>{{ t('shareWorkspace') }}</h2>
    <template v-if="team && !teamTab">
      <div class="page-label">
        <span>{{ page?.icon || '📄' }}</span>
        <strong class="truncate">{{ page?.title || t('untitled') }}</strong>
        <button class="icon" :title="t('refreshPermissions')" :disabled="busy" @click="run(reload)">
          <RefreshCw />
        </button>
      </div>
      <div class="notice"><LockKeyhole />{{ t('permissionHint') }}</div>
      <template v-if="cloud?.role === 'owner'">
        <div class="access-row">
          <span class="access-avatar">{{ t('me') }}</span><strong class="truncate">{{
            t('youAdmin')
          }}</strong
          ><small>{{ t('fullAccess') }}</small>
        </div>
        <div class="access-row" v-for="person in members" :key="person.id">
          <span class="access-avatar">{{ person.login.slice(0, 1) }}</span>
          <div class="truncate">
            <strong>{{ person.login }}</strong><small>{{ person.id.slice(0, 10) }}</small>
          </div>
          <select
            :disabled="busy"
            v-model="choice[person.id]"
            :aria-label="t('memberAccess', { name: person.login })"
          >
            <option value="none">{{ t('none') }}</option>
            <option value="viewer">{{ t('view') }}</option>
            <option value="editor">{{ t('edit') }}</option>
          </select>
        </div>
        <button class="invite-person" @click="switchTab(true)">
          <UserPlus />{{ t('inviteVerify') }}
        </button>
        <p v-if="changed">{{ t('rotateHint') }}</p>
      </template>
      <p v-else>
        {{ team.canEdit(pageId) ? t('canEdit') : t('canView') }}
      </p>
      <div class="pair">
        <button class="button" :disabled="busy" @click="run(() => copy(url + '#page-' + pageId))">
          <Check v-if="copied" /><Link2 v-else />{{ copied ? t('copied') : t('copyLink') }}
        </button>
        <button
          v-if="cloud?.role === 'owner' && members.length"
          class="button primary end"
          :disabled="busy || !changed"
          @click="run(applyPermissions)"
        >
          {{ t('savePermissions') }}
        </button>
      </div>
      <small>{{ t('linkAccess') }}</small>
    </template>
    <template v-else-if="!space.cloud">
      <div class="notice"><LockKeyhole />{{ t('localOnly') }}</div>
      <template v-if="session.mode === 'local'">
        <p>{{ t('localMode') }}</p>
        <div class="pair">
          <a
            class="button primary"
            :href="
              language === 'zh'
                ? 'https://github.com/yaooort/foldmark#部署云端协作'
                : 'https://github.com/yaooort/foldmark/blob/main/README.en.md#deploy-a-team-workspace'
            "
            target="_blank"
            rel="noreferrer"
            >{{ t('setup') }} <ArrowUpRight /></a
          ><button class="button" @click="emit('close')">{{ t('ok') }}</button>
        </div>
      </template>
      <a v-else-if="!session.user" class="button primary" href="/?cloud=1"
        ><LogIn />{{ t('teamLogin') }}</a
      >
      <template v-else-if="waiting">
        <div v-if="waiting.user.owner && !waiting.epoch">
          <p>{{ t('adminVerified') }}</p>
          <button class="button primary" :disabled="busy" @click="run(activate)">
            {{ t('createTeam') }}
          </button>
        </div>
        <template v-else>
          <p>{{ t('awaiting') }}</p>
          <code class="fingerprint">{{ waiting.dev.id }}</code>
          <button class="button" @click="run(activate)"><RefreshCw />{{ t('checkApproval') }}</button>
        </template>
        <button class="button" @click="run(logout)">{{ t('logout') }}</button>
      </template>
      <button v-else class="button primary" @click="run(activate)">{{ t('enterTeam') }}</button>
    </template>
    <template v-else-if="cloud">
      <div class="notice">
        <ShieldCheck />{{ t('encrypted') }} · {{ displayLogin(cloud.user.login) }}
        {{
          cloud.user.login === '管理员'
            ? ''
            : cloud.role === 'owner'
              ? '· ' + t('admin')
              : cloud.role === 'viewer'
                ? '· ' + t('member')
                : '· ' + t('creator')
        }}
      </div>
      <template v-if="cloud.role === 'owner'">
        <h3>{{ t('invite') }}</h3>
        <p>{{ t('inviteHint') }}</p>
        <template v-if="session.codes">
          <div class="copyline">
            <input
              v-model="nickname"
              :placeholder="t('nickname')"
              maxlength="24"
              @input="inviteURL = ''"
              @keydown.enter="!busy && run(invite)"
            /><button class="button" :disabled="busy || !nickname.trim()" @click="run(invite)">
              {{ t('inviteLink') }}
            </button>
          </div>
          <template v-if="inviteURL">
            <p>{{ t('singleUse') }}</p>
            <div class="copyline">
              <input readonly :value="inviteURL" /><button
                class="button"
                @click="run(() => copy(inviteURL))"
              >
                <Check v-if="copied" /><Clipboard v-else />{{ t('copy') }}
              </button>
            </div>
          </template>
        </template>
        <div v-for="ticket of status?.invitations" :key="ticket.uid" class="member">
          <Users />{{ ticket.login }}
          <small>{{ t('expires', { date: new Date(ticket.exp).toLocaleString(locale) }) }}</small>
          <span class="spacer" />
          <button class="button danger" :disabled="busy" @click="run(() => cancelInvite(ticket.uid))">
            {{ t('revokeInvite') }}
          </button>
        </div>
        <div class="line">
          <h3>{{ t('devices') }}</h3>
          <button class="icon" :title="t('refresh')" @click="run(reload)"><RefreshCw /></button>
        </div>
        <div v-for="d of status?.members" :key="d.id" class="member">
          <Users />{{ displayLogin(d.login) }}
          <small
            >{{ d.id.slice(0, 10) }} ·
            {{
              {
                owner: t('admin'),
                pending: t('awaitingApproval'),
                viewer: t('member'),
                editor: t('canCreate'),
              }[d.role]
            }}</small
          >
          <span class="spacer" />
          <small v-if="d.id === cloud.dev.id">{{ t('thisDevice') }}</small>
          <template v-else>
            <button v-if="d.role === 'pending'" class="button" @click="verifying = d">
              {{ t('verify') }}
            </button>
            <button class="button danger" :disabled="busy" @click="run(() => revoke(d))">
              {{ d.role === 'pending' ? t('reject') : t('remove') }}
            </button>
          </template>
        </div>
        <div v-if="verifying" class="verify">
          <strong>{{ t('verifyFingerprint', { name: displayLogin(verifying.login) }) }}</strong>
          <code class="fingerprint">{{ verifying.id }}</code>
          <div class="pair">
            <select
              v-if="verifying.uid !== cloud.user.uid"
              v-model="role"
              :aria-label="t('createAccess')"
            >
              <option value="viewer">{{ t('grantedOnly') }}</option>
              <option value="editor">{{ t('allowCreate') }}</option>
            </select>
            <strong v-else>{{ t('adminAccess') }}</strong>
            <button class="button primary" :disabled="busy" @click="run(approve)">
              {{ t('approve') }}
            </button>
          </div>
        </div>
        <h3>{{ t('privateRepo') }}</h3>
        <p>
          {{
            errorText(status?.error) ||
            (status?.github
              ? status.archived
                ? t('lastArchive', { date: new Date(status.archived).toLocaleString(locale) })
                : t('waitingArchive')
              : t('noArchive'))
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
            {{ t('archiveNow') }}
          </button>
          <button
            class="button"
            @click="
              run(async () => {
                recovery = recovery ? '' : cloud!.epoch + '.' + (await exportKey(space.key))
              })
            "
          >
            {{ recovery ? t('hideRecovery') : t('showRecovery') }}
          </button>
        </div>
        <template v-if="recovery"
          ><p class="danger">{{ t('recoveryHint') }}</p>
          <code class="fingerprint">{{ recovery }}</code>
          <button class="button" @click="finishBackup">{{ t('savedRecovery') }}</button></template
        >
      </template>
      <p>{{ t('fingerprint') }} {{ cloud.dev.id.slice(0, 16) }}</p>
      <button class="button" @click="run(logout)">{{ t('signOutHere') }}</button>
    </template>
    <p class="danger" v-if="error">{{ errorText(error) }}</p>
  </section>
</template>
