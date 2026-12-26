<script setup lang="ts">
import { t, language, errorText } from '../i18n'
import { signInErrors } from '../i18n/signIn'
import { ref } from 'vue'
import {
  ArrowRight,
  KeyRound,
  ShieldCheck,
  Laptop,
  CircleHelp,
  Eye,
  EyeOff,
  LoaderCircle,
} from '@lucide/vue'
import LanguagePicker from './LanguagePicker.vue'
import Cover from './Cover.vue'
import { api, type Session } from '../core/cloud'

const props = defineProps<{ session: Session; invitation: string }>()
const code = ref(props.invitation)
const error = ref(''),
  busy = ref(false),
  reveal = ref(false),
  help = ref(false)
if (location.hash.startsWith('#sign-in-')) {
  const reason = location.hash.slice('#sign-in-'.length)
  if (Object.hasOwn(signInErrors, reason))
    error.value = signInErrors[reason as keyof typeof signInErrors][0]
  history.replaceState(null, '', location.pathname + location.search)
}
async function login() {
  if (!code.value.trim() || busy.value) return
  busy.value = true
  try {
    await api('access', { code: code.value.trim() })
    code.value = ''
    location.replace('/?cloud=1' + (location.hash.startsWith('#page-') ? location.hash : ''))
  } catch (e) {
    error.value = (e as Error).message
    busy.value = false
  }
}
</script>
<template>
  <section class="entry">
    <div class="entrance">
      <div class="entry-header">
        <div class="wordmark">
          <img src="/mark.svg" alt="" width="36" height="36" />Foldmark
          <span v-if="language === 'zh'">{{ t('appName') }}</span>
        </div>
        <LanguagePicker compact />
      </div>
      <div class="gate">
        <h1>{{ invitation ? t('join') : t('welcome') }}</h1>
        <p>
          {{ invitation ? t('verifyInvite') : t('invitationOnly') }}
        </p>
        <a v-if="session.google && !invitation" href="/api/google/login" class="entry-link google"
          ><b>G</b>{{ t('google') }}</a
        >
        <p v-if="error" class="danger" role="alert">{{ errorText(error) }}</p>
        <form v-if="session.codes" @submit.prevent="login">
          <label for="access-code">{{ invitation ? t('inviteCode') : t('loginCode') }}</label>
          <div class="pass">
            <KeyRound :size="18" /><input
              id="access-code"
              :type="reveal ? 'text' : 'password'"
              autocomplete="off"
              maxlength="2048"
              v-model="code"
              :placeholder="t('enterCode')"
              @input="error = ''"
            />
            <button
              type="button"
              :aria-label="reveal ? t('hideCode') : t('showCode')"
              @click="reveal = !reveal"
            >
              <EyeOff v-if="reveal" /><Eye v-else />
            </button>
          </div>
          <button class="enter-team" :disabled="busy || !code.trim()">
            {{ invitation ? t('accept') : t('enter') }}
            <LoaderCircle v-if="busy" class="spin" /><ArrowRight v-else />
          </button>
        </form>
        <a v-if="session.oauth && !invitation" href="/api/login" class="entry-link"
          >{{ t('github') }}<ArrowRight :size="17"
        /></a>
        <div v-if="help" class="entry-help">
          {{ t('signInHint') }}
          <a class="entry-link" href="/?local=1"><Laptop :size="18" />{{ t('openLocal') }}</a>
        </div>
      </div>
      <div class="foot">
        <span><ShieldCheck :size="16" />{{ t('encrypted') }}</span
        ><button @click="help = !help" :aria-expanded="help"><CircleHelp />{{ t('signInHelp') }}</button>
      </div>
    </div>
    <div class="scenic"><Cover theme="lake" /></div>
  </section>
</template>

<style scoped>
.entry {
  display: grid;
  grid-template-columns: 46% 54%;
  background: #fcfcfa;
  color: #1a2a29;
  height: 100dvh;
  overflow: auto;
}
.entrance {
  min-height: 620px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  padding: clamp(30px, 5vh, 65px) clamp(35px, 4vw, 78px) clamp(22px, 4vh, 48px);
}
.scenic {
  position: relative;
  overflow: hidden;
}
.scenic .cover {
  height: 100%;
  position: absolute;
  inset: 0;
}
.entry-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}
.wordmark,
.foot,
.foot span,
.pass,
.entry-link {
  display: flex;
  align-items: center;
  gap: 10px;
}
.wordmark {
  font-size: 25px;
  font-weight: 675;
  letter-spacing: -1.05px;
}
.wordmark span {
  font-size: 17px;
  letter-spacing: 0.08em;
  font-weight: 620;
  margin-left: 3px;
  border-left: 1px solid #d9deda;
  line-height: 19px;
  padding-left: 14px;
}
.gate {
  width: min(100%, 368px);
  align-self: center;
  padding-block: 38px;
}
.gate h1 {
  font-size: clamp(34px, 3vw, 46px);
  font-weight: 680;
  line-height: 1.32;
  letter-spacing: -0.04em;
}
.gate > p {
  margin: 12px 0 35px;
  line-height: 1.75;
  color: #67726f;
  font-size: 15px;
}
.gate label {
  font-size: 14px;
  font-weight: 550;
}
.pass {
  margin-top: 10px;
  background: white;
  border: 1px solid #dcdedb;
  border-radius: 10px;
  height: 50px;
  color: #7b8582;
  gap: 12px;
  padding: 0 12px 0 16px;
  box-shadow: 0 1px 2px #14352c06;
}
.pass:focus-within {
  border-color: #297569;
  box-shadow: 0 0 0 3px #29756914;
}
.pass input {
  flex: 1;
  color: #173b35;
  height: 100%;
  font-size: 15px;
}
.pass button {
  padding: 4px;
}
.enter-team,
.entry-link {
  margin-top: 18px;
  height: 49px;
  border-radius: 10px;
  width: 100%;
  font-size: 15px;
  font-weight: 550;
  justify-content: center;
  gap: 10px;
}
.enter-team {
  background: #174d44;
  color: white;
  box-shadow: 0 2px 5px #173c3120;
}
.enter-team:hover:not(:disabled) {
  background: #103f37;
}
.enter-team:disabled {
  opacity: 0.92;
}
.entry-link {
  border: 1px solid #dcdedb;
  background: #fff;
  color: #364542;
}
.google {
  margin-bottom: 20px;
}
.google b {
  color: #3571d5;
  font-size: 20px;
}
.entry-link:hover {
  background: #f1f4f2;
}
.foot,
.foot button {
  font-size: 13px;
  color: #61716c;
  gap: 6px;
}
.foot {
  justify-content: space-between;
}
.foot span {
  gap: 6px;
}
.foot span svg {
  color: #2e7368;
}
.foot button {
  padding: 5px;
}
.foot button svg {
  width: 15px;
  height: 15px;
}
.entry-help,
.gate .danger {
  line-height: 1.7;
  font-size: 13px;
  margin-top: 12px;
}
.entry-help {
  padding: 12px 15px;
  background: #edf2ee;
  border-radius: 8px;
  color: #4e625c;
}
@media (max-width: 800px) {
  .entry {
    grid-template-columns: 1fr;
    grid-template-rows: clamp(135px, 25vh, 350px) 1fr;
  }
  .scenic {
    grid-row: 1;
  }
  .entrance {
    min-height: auto;
    padding: 28px clamp(23px, 7vw, 55px) 22px;
  }
  .entry-header {
    position: absolute;
    right: 6vw;
    top: 22px;
    left: 6vw;
    z-index: 1;
  }
  .wordmark {
    font-size: 21px;
    padding: 6px 11px 6px 7px;
    background: #fffdf2ed;
    border-radius: 10px;
  }
  .wordmark img {
    width: 30px;
    height: 30px;
  }
  .wordmark span {
    font-size: 15px;
    border-color: #173c313d;
  }
  .gate {
    padding: 8px 0 28px;
    margin: auto;
  }
  .gate h1 {
    font-size: 32px;
  }
  .gate > p {
    margin: 8px 0 24px;
  }
  .pass input {
    font-size: 16px;
  }
  .foot {
    width: min(100%, 368px);
    align-self: center;
  }
}
@media (max-width: 425px) {
  .wordmark span {
    display: none;
  }
  .wordmark {
    font-size: 18px;
    gap: 6px;
  }
  .foot {
    flex-wrap: wrap;
  }
}
</style>
