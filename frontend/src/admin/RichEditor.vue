<script setup>
// Small rich-text editor (TipTap). Only the formatting the site actually
// renders is offered — headings, bold, italic, lists, quotes, links — and
// the backend strips anything else, so what you see is what students get.
import { watch, onBeforeUnmount } from 'vue';
import { useEditor, EditorContent } from '@tiptap/vue-3';
import StarterKit from '@tiptap/starter-kit';

const props = defineProps({ modelValue: { type: Object, default: null }, placeholder: { type: String, default: '' }, compact: { type: Boolean, default: false } });
const emit = defineEmits(['update:modelValue']);

const isEmpty = (ed) => ed.isEmpty;
const editor = useEditor({
  content: props.modelValue || '',
  extensions: [
    StarterKit.configure({
      heading: { levels: [2, 3, 4] },
      code: false, codeBlock: false, strike: false, underline: false, horizontalRule: false,
      link: { openOnClick: false, autolink: true, protocols: ['http', 'https', 'mailto'] },
    }),
  ],
  onUpdate: ({ editor: ed }) => emit('update:modelValue', isEmpty(ed) ? null : ed.getJSON()),
});

// Outside changes (e.g. switching pages) replace the content.
watch(() => props.modelValue, (v) => {
  const ed = editor.value;
  if (!ed) return;
  const cur = ed.getJSON();
  if (JSON.stringify(v || null) !== JSON.stringify(isEmpty(ed) ? null : cur)) ed.commands.setContent(v || '', { emitUpdate: false });
});
onBeforeUnmount(() => editor.value?.destroy());

function setLink() {
  const ed = editor.value;
  const prev = ed.getAttributes('link').href || '';
  const url = window.prompt('Link to (https://… or /lessons/…). Leave empty to remove.', prev);
  if (url === null) return;
  if (!url) ed.chain().focus().unsetLink().run();
  else ed.chain().focus().extendMarkRange('link').setLink({ href: url }).run();
}

const tools = [
  { label: 'B', title: 'Bold', run: (e) => e.chain().focus().toggleBold().run(), active: (e) => e.isActive('bold'), style: 'font-weight:700' },
  { label: 'I', title: 'Italic', run: (e) => e.chain().focus().toggleItalic().run(), active: (e) => e.isActive('italic'), style: 'font-style:italic' },
  { label: 'H', title: 'Heading', run: (e) => e.chain().focus().toggleHeading({ level: 3 }).run(), active: (e) => e.isActive('heading') },
  { label: '•', title: 'Bullet list', run: (e) => e.chain().focus().toggleBulletList().run(), active: (e) => e.isActive('bulletList') },
  { label: '1.', title: 'Numbered list', run: (e) => e.chain().focus().toggleOrderedList().run(), active: (e) => e.isActive('orderedList') },
  { label: '❝', title: 'Quote', run: (e) => e.chain().focus().toggleBlockquote().run(), active: (e) => e.isActive('blockquote') },
];
</script>

<template>
  <div class="rich" :class="{ compact }">
    <div v-if="editor" class="tools">
      <button v-for="t in tools" :key="t.title" type="button" class="tool" :class="{ on: t.active(editor) }" :title="t.title" :style="t.style" @click="t.run(editor)">{{ t.label }}</button>
      <button type="button" class="tool" :class="{ on: editor.isActive('link') }" title="Link" @click="setLink">Link</button>
    </div>
    <EditorContent :editor="editor" class="area prose" :data-placeholder="placeholder" />
  </div>
</template>

<style scoped>
.rich { border: var(--line); border-radius: 8px; background: var(--white); }
.tools { display: flex; gap: 4px; padding: 6px; border-bottom: 1.5px solid var(--ink); flex-wrap: wrap; }
.tool { font: 500 0.9rem var(--font-head); min-width: 34px; height: 30px; border: 1.5px solid transparent; border-radius: 6px; background: none; cursor: pointer; }
.tool:hover { border-color: var(--ink); }
.tool.on { background: var(--cyan); border-color: var(--ink); }
.area :deep(.tiptap) { padding: 10px 12px; min-height: 120px; outline: none; }
.compact .area :deep(.tiptap) { min-height: 64px; }
.area :deep(.tiptap p.is-editor-empty:first-child::before) { content: attr(data-placeholder); color: #999; float: left; height: 0; pointer-events: none; }
</style>
