<script setup lang="ts">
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
import Cover from './Cover.vue'
import { api, type Session } from '../core/cloud'

const props = defineProps<{ session: Session; invitation: string }>()
const code = ref(props.invitation)
const error = ref(''),
  busy = ref(false),
  reveal = ref(false),
  help = ref(false)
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
      <div class="wordmark">
        <img src="/mark.svg" alt="" width="36" height="36" />Foldmark <span>叠页</span>
      </div>
      <div class="gate">
        <h1>{{ invitation ? '加入团队' : '欢迎回来' }}</h1>
        <p>
          {{
            invitation
              ? '接受邀请后，请联系管理员核对这台设备。'
              : '登录你的私人知识库，继续上次的写作。'
          }}
        </p>
        <a v-if="session.google" href="/api/google/login" class="entry-link google"
          ><b>G</b>使用 Google 登录</a
        >
        <form v-if="session.codes" @submit.prevent="login">
          <label for="access-code">{{ invitation ? '团队邀请码' : '登录码' }}</label>
          <div class="pass">
            <KeyRound :size="18" /><input
              id="access-code"
              :type="reveal ? 'text' : 'password'"
              autocomplete="off"
              maxlength="2048"
              v-model="code"
              placeholder="输入管理员登录码或邀请码"
              @input="error = ''"
            />
            <button
              type="button"
              :aria-label="reveal ? '隐藏登录码' : '显示登录码'"
              @click="reveal = !reveal"
            >
              <EyeOff v-if="reveal" /><Eye v-else />
            </button>
          </div>
          <p v-if="error" class="danger" role="alert">{{ error }}</p>
          <button class="enter-team" :disabled="busy || !code.trim()">
            {{ invitation ? '接受邀请' : '进入工作空间' }}
            <LoaderCircle v-if="busy" class="spin" /><ArrowRight v-else />
          </button>
        </form>
        <a v-if="session.oauth" href="/api/login" class="entry-link"
          >使用 GitHub 登录<ArrowRight :size="17"
        /></a>
        <div class="split">或</div>
        <a class="entry-link" href="/?local=1"><Laptop :size="18" />打开本机工作空间</a>
        <div v-if="help" class="entry-help">
          首次登录请使用部署时保存的管理员登录码。团队成员请向管理员索取邀请链接。选择本机工作空间时，文档仅保存在此浏览器。
        </div>
      </div>
      <div class="foot">
        <span><ShieldCheck :size="16" />端到端加密</span
        ><button @click="help = !help" :aria-expanded="help"><CircleHelp />登录帮助</button>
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
.wordmark,
.foot,
.foot span,
.pass,
.split,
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
.split {
  color: #8c9693;
  font-size: 12px;
  gap: 15px;
  margin: 24px 0;
}
.split:before,
.split:after {
  height: 1px;
  content: '';
  background: #e1e4e1;
  flex: 1;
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
  .wordmark {
    position: absolute;
    top: 22px;
    left: 6vw;
    z-index: 1;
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
  .split {
    margin: 19px 0;
  }
  .foot {
    width: min(100%, 368px);
    align-self: center;
  }
}
</style>
