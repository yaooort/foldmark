<script setup lang="ts">
import { Globe2 } from '@lucide/vue'
import { languageMode, t } from '../i18n'
defineProps<{ compact?: boolean }>()
</script>

<template>
  <label class="language-picker" :class="{ compact }">
    <Globe2 :size="16" aria-hidden="true" />
    <span v-if="!compact">{{ t('language') }}</span>
    <select v-model="languageMode" :aria-label="t('language')">
      <option value="auto">{{ t('automatic') }}</option>
      <option value="zh" lang="zh-CN">简体中文</option>
      <option value="en" lang="en">English</option>
    </select>
  </label>
</template>

<style scoped>
.language-picker {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 5px 9px;
  font-size: 14px;
}
select {
  margin-left: auto;
  cursor: pointer;
}
.compact {
  gap: 4px;
  color: #465b55;
  font-size: 13px;
  background: #fcfcfaf2;
  padding: 6px 8px;
  border-radius: 8px;
}
.compact:hover {
  background: #edf2ee;
}
.compact select {
  padding: 4px 0;
  border: none;
  color: inherit;
  background: transparent;
  font: inherit;
}
</style>
