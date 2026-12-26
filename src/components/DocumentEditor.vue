<script setup lang="ts">
import { t, language, displayLogin } from '../i18n'
import { computed, ref, watch, onBeforeUnmount, nextTick } from 'vue'
import { EditorContent, useEditor } from '@tiptap/vue-3'
import { BubbleMenu } from '@tiptap/vue-3/menus'
import DragHandle from '@tiptap/extension-drag-handle-vue-3'
import { Collaboration } from '@tiptap/extension-collaboration'
import { CollaborationCaret } from '@tiptap/extension-collaboration-caret'
import { Placeholder } from '@tiptap/extensions'
import {
  Bold,
  Italic,
  Underline,
  Strikethrough,
  Code2,
  Link2,
  GripVertical,
  Plus,
  Text,
  Heading1,
  Heading2,
  Heading3,
  List,
  ListOrdered,
  ListChecks,
  Quote,
  Minus,
  SquareCode,
  Table2,
  ImagePlus,
  FilePlus2,
  Paperclip,
  Trash2,
  Check,
  X,
} from '@lucide/vue'
import { extensions } from '../core/book'
import { acceptedImages, readAttachments } from '../core/attachments'
import { download } from '../core/transfer'
import type { Workspace } from '../core/sync'
import { TeamSpace } from '../core/team'

const props = defineProps<{ space: Workspace | TeamSpace; id: string; name: string }>()
const emit = defineEmits<{ navigate: [id: string]; message: [text: string]; child: []; change: [] }>()
const { space, id } = props
const book = space.book.forPage(id)
const editable = computed(() => space.canEdit(id))
const file = ref<HTMLInputElement>()
const popup = ref<HTMLElement>()
const visible = ref(false),
  selected = ref(0),
  pos = ref({ left: 0, top: 0 }),
  query = ref('')
let from = 0,
  to = 0,
  handlePos = 0
const link = ref(''),
  linking = ref(false)
const commands = computed(
  () =>
    [
      [t('text'), 'text', Text],
      [t('h1'), 'h1', Heading1],
      [t('h2'), 'h2', Heading2],
      [t('h3'), 'h3', Heading3],
      [t('taskList'), 'todo', ListChecks],
      [t('bullets'), 'list', List],
      [t('numbered'), 'ordered', ListOrdered],
      [t('quote'), 'quote', Quote],
      [t('codeBlock'), 'code', SquareCode],
      [t('divider'), 'line', Minus],
      [t('table'), 'table', Table2],
      [t('image'), 'image', ImagePlus],
      [t('file'), 'file', Paperclip],
      [t('child'), 'page', FilePlus2],
    ] as const,
)
const shown = computed(() =>
  commands.value.filter(
    (c) =>
      (c[1] !== 'page' || space.canWrite) &&
      (c[0].toLowerCase().includes(query.value.toLowerCase()) ||
        c[1].includes(query.value.toLowerCase())),
  ),
)
const close = () => {
  visible.value = false
}
function choose(action: string) {
  const e = editor.value
  if (!e) return
  close()
  if (to > from) e.chain().focus().deleteRange({ from, to }).run()
  const chain = e.chain().focus()
  switch (action) {
    case 'h1':
      chain.setHeading({ level: 1 }).run()
      break
    case 'h2':
      chain.setHeading({ level: 2 }).run()
      break
    case 'h3':
      chain.setHeading({ level: 3 }).run()
      break
    case 'todo':
      chain.toggleTaskList().run()
      break
    case 'list':
      chain.toggleBulletList().run()
      break
    case 'ordered':
      chain.toggleOrderedList().run()
      break
    case 'quote':
      chain.toggleBlockquote().run()
      break
    case 'code':
      chain.toggleCodeBlock().run()
      break
    case 'line':
      chain.setHorizontalRule().run()
      break
    case 'table':
      chain.insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()
      break
    case 'file':
    case 'image':
      pickFiles(action === 'image')
      break
    case 'page':
      emit('child')
      break
    default:
      chain.setParagraph().run()
  }
}
function pickFiles(images = true) {
  if (!file.value || !editable.value) return
  file.value.accept = images ? acceptedImages : ''
  file.value.click()
}
async function insert(files: File[], position?: number | 'end') {
  if (!editable.value || !files.length) return
  try {
    const attachments = await readAttachments(files)
    const e = editor.value
    if (!e || e.isDestroyed || !editable.value) return
    if (position === 'end') e.commands.focus('end')
    else if (typeof position === 'number')
      e.commands.setTextSelection(Math.min(position, e.state.doc.content.size))
    book.doc.transact(() => {
      const refs: string[] = []
      const contents = attachments.map(({ name, bytes, image }) => {
        const src = book.addFile(name, bytes)
        refs.push(src)
        return image
          ? { type: 'image', attrs: { src, alt: name } }
          : { type: 'text', text: '📎 ' + name, marks: [{ type: 'link', attrs: { href: src } }] }
      })
      if (!e.chain().focus().insertContent(contents).run()) {
        for (const ref of refs) book.files.delete(ref.slice(7))
        throw Error('当前位置无法插入，请在正文段落中重试')
      }
    })
  } catch (err) {
    emit('message', err instanceof Error ? err.message : '文件读取失败，请重试')
  }
}
function dropFiles(event: DragEvent) {
  const e = editor.value
  if (!e || !editable.value || !event.dataTransfer) return
  const files = Array.from(event.dataTransfer.files)
  const inside = event.target instanceof Node && e.view.dom.contains(event.target)
  const at = inside ? e.view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos : undefined
  void insert(files, at ?? 'end')
}
function picked(e: Event) {
  const input = e.target as HTMLInputElement
  void insert(Array.from(input.files || []))
  input.value = ''
}
function openMenu(start: number, end: number, term = '') {
  const el = editor.value
  if (!el) return
  from = start
  to = end
  query.value = term
  selected.value = 0
  const point = el.view.coordsAtPos(start)
  pos.value = { left: Math.max(8, Math.min(point.left, window.innerWidth - 264)), top: point.bottom + 6 }
  visible.value = true
  nextTick(() => {
    if (!popup.value) return
    if (pos.value.top + popup.value.offsetHeight > window.innerHeight)
      pos.value.top = Math.max(8, point.top - popup.value.offsetHeight - 7)
    popup.value.scrollTop = 0
  })
}
function plus() {
  const e = editor.value
  if (!e) return
  const after = handlePos + (e.state.doc.nodeAt(handlePos)?.nodeSize || 0)
  e.chain()
    .focus()
    .insertContentAt(after, { type: 'paragraph' })
    .setTextSelection(after + 1)
    .run()
  openMenu(after + 1, after + 1)
}
function applyLink() {
  const url = link.value.trim()
  if (url && !/^(https?:\/\/|mailto:|#)/i.test(url)) {
    emit('message', t('linkHint'))
    return
  }
  const chain = editor.value?.chain().focus().extendMarkRange('link')
  if (url) chain?.setLink({ href: url }).run()
  else chain?.unsetLink().run()
  linking.value = false
}
const userColor = ['#008b83', '#8453c1', '#d58a33', '#387ada', '#c45180'][book.doc.clientID % 5]
const editor = useEditor({
  extensions: [
    ...extensions((src) => book.url(src)),
    Collaboration.configure({ fragment: book.fragment(id) }),
    CollaborationCaret.configure({
      provider: space,
      user: { name: props.name, color: userColor },
      render: (user) => CollaborationCaret.options.render({ ...user, name: displayLogin(user.name) }),
    }),
    Placeholder.configure({
      placeholder: () => t('editorHint'),
      showOnlyCurrent: true,
    }),
  ],
  editable: editable.value,
  editorProps: {
    attributes: () => ({ role: 'textbox', 'aria-label': t('pageBody'), spellcheck: 'false' }),
    handlePaste: (_, e) => {
      const files = Array.from(e.clipboardData?.files ?? [])
      if (!files.length) return false
      void insert(files)
      return true
    },
    handleClick: (_, __, event) => {
      const a = (event.target as HTMLElement).closest('a')
      if (!a) return false
      const href = a.getAttribute('href') || ''
      event.preventDefault()
      if (href.startsWith('#page-')) emit('navigate', href.slice(6))
      else if (href.startsWith('#asset-')) {
        const f = book.files.get(href.slice(7))
        if (f) download(f.name, f.bytes)
      } else if (/^https?:\/\/|^mailto:/i.test(href)) window.open(href, '_blank', 'noopener,noreferrer')
      else emit('message', t('badLink'))
      return true
    },
    handleKeyDown: (_, e) => {
      if (e.isComposing) return false
      if (visible.value) {
        if (e.key === 'Escape') {
          close()
          return true
        }
        if (e.key === 'Enter' && shown.value.length) {
          choose(shown.value[selected.value][1])
          return true
        }
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          if (shown.value.length)
            selected.value =
              (selected.value + (e.key === 'ArrowDown' ? 1 : -1) + shown.value.length) %
              shown.value.length
          nextTick(() => popup.value?.querySelector('.active')?.scrollIntoView({ block: 'nearest' }))
          return true
        }
      }
      return false
    },
  },
  onCreate: () => {
    space.awareness.setLocalStateField('page', id)
    emit('change')
  },
  onSelectionUpdate: ({ editor: e }) => {
    if (visible.value && e.state.selection.from !== to) close()
  },
  onBlur: () => {
    close()
  },
  onUpdate: ({ editor: e }) => {
    emit('change')
    if (!e.isFocused || !editable.value) return
    const { $from } = e.state.selection
    const line = $from.parent.textBetween(0, $from.parentOffset)
    const term = /(?:^|\s)[/／]([a-zA-Z0-9\u4e00-\u9fa5]{0,10})$/.exec(line)
    if (term && !e.isActive('codeBlock')) openMenu($from.pos - term[1].length - 1, $from.pos, term[1])
    else close()
  },
})
// Refresh editor decorations without remounting or modifying the shared document.
watch(language, () => {
  selected.value = 0
  const view = editor.value?.view
  if (view) view.updateState(view.state)
})
function outline() {
  const result: { title: string; level: number; pos: number }[] = []
  editor.value?.state.doc.descendants((node, pos) => {
    if (node.type.name === 'heading' && node.textContent)
      result.push({ title: node.textContent, level: node.attrs.level, pos })
  })
  return result
}
function jump(pos: number) {
  const dom = editor.value?.view.nodeDOM(pos)
  if (dom instanceof HTMLElement) dom.scrollIntoView({ behavior: 'smooth', block: 'center' })
}
defineExpose({
  pickFiles,
  dropFiles,
  outline,
  jump,
  focus: () => editor.value?.commands.focus('end'),
  menu: () => {
    const e = editor.value
    if (e) {
      e.commands.focus()
      openMenu(e.state.selection.from, e.state.selection.from)
    }
  },
})
onBeforeUnmount(() => {
  space.awareness.setLocalStateField('cursor', null)
  if (space instanceof TeamSpace) space.leavePage()
})
</script>

<template>
  <div class="editor-shell" v-if="editor">
    <input type="file" ref="file" multiple hidden @change="picked" />
    <DragHandle
      v-if="editable"
      :editor="editor"
      :on-node-change="
        ({ pos }: { pos: number }) => {
          if (pos >= 0) handlePos = pos
        }
      "
    >
      <div class="block-handle">
        <button :title="t('insertBelow')" @mousedown.prevent.stop @click="plus">
          <Plus :size="17" /></button
        ><GripVertical :size="16" />
      </div>
    </DragHandle>
    <BubbleMenu v-if="editable" :editor="editor" :options="{ placement: 'top', offset: 8 }">
      <div class="bubble shadow">
        <template v-if="!linking">
          <button
            :title="t('bold')"
            :class="{ active: editor.isActive('bold') }"
            @click="editor.chain().focus().toggleBold().run()"
          >
            <Bold />
          </button>
          <button
            :title="t('italic')"
            :class="{ active: editor.isActive('italic') }"
            @click="editor.chain().focus().toggleItalic().run()"
          >
            <Italic />
          </button>
          <button
            :title="t('underline')"
            :class="{ active: editor.isActive('underline') }"
            @click="editor.chain().focus().toggleUnderline().run()"
          >
            <Underline />
          </button>
          <button
            :title="t('strike')"
            :class="{ active: editor.isActive('strike') }"
            @click="editor.chain().focus().toggleStrike().run()"
          >
            <Strikethrough />
          </button>
          <button
            :title="t('inlineCode')"
            :class="{ active: editor.isActive('code') }"
            @click="editor.chain().focus().toggleCode().run()"
          >
            <Code2 />
          </button>
          <button
            :title="t('link')"
            @click="
              () => {
                link = editor?.getAttributes('link').href || ''
                linking = true
              }
            "
          >
            <Link2 />
          </button>
        </template>
        <template v-else
          ><input
            v-model="link"
            placeholder="https://"
            @keydown.enter="applyLink"
            @keydown.esc="linking = false" /><button :title="t('apply')" @click="applyLink">
            <Check /></button
          ><button :title="t('cancel')" @click="linking = false"><X /></button
        ></template>
      </div>
    </BubbleMenu>
    <div v-if="editor.isActive('table') && editable" class="table-tools shadow">
      <button @click="editor.chain().focus().addRowAfter().run()">{{ t('addRow') }}</button><button
        @click="editor.chain().focus().addColumnAfter().run()"
      >
        {{ t('addColumn') }}
      </button>
      <button @click="editor.chain().focus().deleteRow().run()">{{ t('deleteRow') }}</button><button
        @click="editor.chain().focus().deleteColumn().run()"
      >
        {{ t('deleteColumn') }}
      </button>
      <button :title="t('deleteTable')" @click="editor.chain().focus().deleteTable().run()">
        <Trash2 />
      </button>
    </div>
    <EditorContent :editor="editor" />
    <Teleport to="body">
      <div
        ref="popup"
        class="slash menu shadow"
        v-if="visible"
        :style="{ top: pos.top + 'px', left: pos.left + 'px' }"
        @mousedown.prevent
      >
        <small>{{ t('blocks') }}</small>
        <button
          v-for="(c, i) in shown"
          :key="c[1]"
          :class="{ active: i === selected }"
          @mouseenter="selected = i"
          @click="choose(c[1])"
        >
          <component :is="c[2]" />{{ c[0] }}<kbd>/{{ c[1] }}</kbd>
        </button>
        <small v-if="!shown.length">{{ t('noCommands') }}</small>
      </div>
    </Teleport>
  </div>
</template>
