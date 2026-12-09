<script setup>
// Editor form for one block. Mutates block.data in place (the parent holds
// the reactive chapter); the backend re-validates every field on save.
// `d` is computed, not a one-time copy: after a save the parent swaps in the
// server's block objects under the same keys, and edits must follow them.
import { computed } from 'vue';
import RichEditor from './RichEditor.vue';
import AssetField from './AssetField.vue';

const props = defineProps({ block: { type: Object, required: true }, courseId: { type: Number, required: true } });
const d = computed(() => props.block.data);

function addImage() { d.value.images.push({ asset: null, caption: '' }); }
function removeImage(i) { d.value.images.splice(i, 1); }
</script>

<template>
  <div class="block-form">
    <template v-if="block.type === 'learn'">
      <div class="field"><label>Heading (optional)</label><input v-model="d.heading" type="text" /></div>
      <div class="field"><label>Text</label><RichEditor v-model="d.text" placeholder="Explain the idea…" /></div>
    </template>

    <template v-if="block.type === 'drill'">
      <div class="field"><label>Drill title</label><input v-model="d.title" type="text" placeholder="e.g. Closed Triad 1-1" /></div>
      <div class="field"><label>Video</label><AssetField v-model="d.video" :course-id="courseId" kind="video" /></div>
      <div class="row">
        <label class="check"><input v-model="d.loop" type="checkbox" /> Loop by default</label>
        <label class="check">Start at
          <select v-model.number="d.speed" style="width:auto;min-height:34px;padding:4px 8px">
            <option :value="0.5">½ speed</option><option :value="0.75">¾ speed</option><option :value="1">full speed</option>
          </select>
        </label>
        <label class="check">Tempo ♩=<input v-model.number="d.bpm" type="number" min="20" max="300" placeholder="—" style="width:90px;min-height:34px;padding:4px 8px" /></label>
      </div>
      <div class="field" style="margin-top:12px"><label>Instructions (optional)</label><RichEditor v-model="d.text" compact placeholder="What to focus on…" /></div>
    </template>

    <template v-if="block.type === 'video'">
      <div class="field"><label>Title (optional)</label><input v-model="d.title" type="text" placeholder="e.g. Introduction" /></div>
      <div class="field"><label>Video</label><AssetField v-model="d.video" :course-id="courseId" kind="video" /></div>
      <div class="field"><label>Caption (optional)</label><input v-model="d.caption" type="text" /></div>
    </template>

    <template v-if="block.type === 'learn' || block.type === 'image'">
      <div class="field">
        <label>Images{{ block.type === 'learn' ? ' (optional)' : '' }}</label>
        <div v-for="(img, i) in d.images" :key="i" class="img-row">
          <AssetField v-model="img.asset" :course-id="courseId" kind="image" />
          <input v-model="img.caption" type="text" placeholder="Caption (optional)" />
          <button type="button" class="btn small ghost" @click="removeImage(i)">Remove</button>
        </div>
        <button type="button" class="btn small" @click="addImage">+ Image</button>
      </div>
    </template>

    <template v-if="block.type === 'bookref'">
      <div class="row">
        <div class="field" style="width:160px"><label>Pages</label><input v-model="d.pages" type="text" placeholder="12–15" /></div>
        <div class="field" style="flex:1"><label>Note (optional)</label><input v-model="d.note" type="text" placeholder="Chord charts for this chapter" /></div>
      </div>
    </template>

    <template v-if="block.type === 'tip'">
      <div class="field">
        <label>Kind</label>
        <div class="row">
          <label class="check"><input v-model="d.tone" type="radio" value="tip" /> Tip</label>
          <label class="check"><input v-model="d.tone" type="radio" value="note" /> Note</label>
          <label class="check"><input v-model="d.tone" type="radio" value="warning" /> Watch out</label>
        </div>
      </div>
      <div class="field"><label>Text</label><RichEditor v-model="d.text" compact /></div>
    </template>
  </div>
</template>

<style scoped>
.img-row { display: grid; gap: 8px; grid-template-columns: 1fr; margin-bottom: 10px; }
@media (min-width: 760px) { .img-row { grid-template-columns: 1.4fr 1fr auto; align-items: center; } }
</style>
