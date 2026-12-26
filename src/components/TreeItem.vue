<script setup lang="ts">
import { t } from '../i18n'
import { computed } from 'vue'
import { Plus, ChevronRight, Ellipsis, FileText, Dot } from '@lucide/vue'
import type { Page } from '../core/book'
const props = defineProps<{
  node: Page
  tree: Map<string, Page[]>
  depth: number
  active: string
  expanded: Set<string>
  canWrite: (id: string) => boolean
  canCreate: boolean
  actions: {
    open: (id: string) => void
    add: (id: string) => void
    toggle: (id: string) => void
    menu: (id: string, event: MouseEvent) => void
    move: (id: string, parent: string, before?: string) => void
  }
}>()
const children = computed(() => props.tree.get(props.node.id) || [])
// Capture mouse drags on the page name only. Touch users can scroll and use “移动到”.
let start: { x: number; y: number } | undefined
let target: HTMLElement | null = null
let dragging = false
function down(e: PointerEvent) {
  dragging = false
  if (!props.canWrite(props.node.id) || e.button !== 0 || e.pointerType === 'touch') return
  start = { x: e.clientX, y: e.clientY }
  const button = e.currentTarget as HTMLElement
  button.setPointerCapture(e.pointerId)
}
function over(e: PointerEvent) {
  if (!start) return
  const { clientX: x, clientY: y } = e
  if (!dragging && Math.hypot(x - start.x, y - start.y) < 6) return
  dragging = true
  target?.removeAttribute('data-drop')
  target = document.elementFromPoint(x, y)?.closest<HTMLElement>('.tree-item') ?? null
  if (!target || target.dataset.page === props.node.id) return
  target.dataset.drop = y - target.getBoundingClientRect().top < 9 ? 'before' : 'inside'
}
function drop() {
  if (target && props.canWrite(props.node.id) && target.dataset.drop) {
    if (target.dataset.drop === 'before')
      props.actions.move(props.node.id, target.dataset.parent || '', target.dataset.page)
    else props.actions.move(props.node.id, target.dataset.page!)
  }
  reset()
}
function reset() {
  target?.removeAttribute('data-drop')
  target = null
  start = undefined
}
</script>
<template>
  <div
    class="tree-item"
    :class="{ current: active === node.id }"
    :style="{ paddingLeft: 6 + Math.min(10, depth) * 17 + 'px' }"
    :data-page="node.id"
    :data-parent="node.parent"
  >
    <button
      :aria-label="expanded.has(node.id) ? t('collapse') : t('expand')"
      class="node-toggle"
      @click="actions.toggle(node.id)"
    >
      <ChevronRight v-if="children.length" :class="{ turn: expanded.has(node.id) }" /><Dot
        v-else
        class="empty-dot"
      />
    </button>
    <button
      class="page-name"
      :aria-current="active === node.id ? 'page' : undefined"
      @pointerdown="down"
      @pointermove="over"
      @pointerup="drop"
      @lostpointercapture="reset"
      @click="(!dragging || $event.detail === 0) && actions.open(node.id)"
      @contextmenu.prevent="actions.menu(node.id, $event)"
    >
      <span class="tree-icon" v-if="node.icon">{{ node.icon }}</span><FileText v-else /><span
        class="truncate"
        >{{ node.title || t('untitled') }}</span
      >
    </button>
    <div class="tree-actions">
      <button :aria-label="t('pageOptions')" @click="actions.menu(node.id, $event)"><Ellipsis /></button>
      <button
        v-if="canCreate && canWrite(node.id)"
        :aria-label="t('addChild')"
        @click="actions.add(node.id)"
      >
        <Plus />
      </button>
    </div>
  </div>
  <template v-if="expanded.has(node.id) && depth < 100">
    <TreeItem
      v-for="child of children"
      :key="child.id"
      :node="child"
      :tree="tree"
      :depth="depth + 1"
      :active="active"
      :expanded="expanded"
      :can-write="canWrite"
      :can-create="canCreate"
      :actions="actions"
    />
    <button
      v-if="!children.length && canCreate && canWrite(node.id)"
      class="no-child"
      :style="{ paddingLeft: 36 + depth * 17 + 'px' }"
      @click="actions.add(node.id)"
    >
      <Plus />{{ t('addChild') }}
    </button>
  </template>
</template>
