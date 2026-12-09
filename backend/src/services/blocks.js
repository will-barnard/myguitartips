// Curriculum blocks. A chapter is an ordered list of typed blocks:
//   { id: uuid, type: 'drill', v: 1, data: {...} }
//
// To add a block type: add it to TYPES (clean + refs + publishProblems),
// add an editor form in frontend/src/admin/blocks/ and a renderer in
// frontend/src/learn/blocks/. No migration — blocks are JSON, and the
// student renderer skips types it doesn't know.
//
// "v" is the per-type data version, so a type's shape can change later and
// old blocks can be upgraded in clean().
import crypto from 'node:crypto';
import { badRequest } from '../lib/errors.js';
import { UUID_RE } from '../lib/http.js';
import { cleanDoc } from './richtext.js';

const str = (v, max) => String(v ?? '').trim().slice(0, max);
const assetRef = (v) => (v && UUID_RE.test(String(v)) ? String(v).toLowerCase() : null);
const bool = (v, dflt) => (v === undefined ? dflt : Boolean(v));

const imageList = (list) => (Array.isArray(list) ? list : []).slice(0, 12)
  .map((i) => ({ asset: assetRef(i?.asset), caption: str(i?.caption, 200) }))
  .filter((i) => i.asset);

export const TYPES = {
  // Explanation: text with optional images. The default teaching block.
  learn: {
    label: 'Learn',
    clean: (d) => ({ heading: str(d.heading, 120), text: cleanDoc(d.text), images: imageList(d.images) }),
    refs: (d) => d.images.map((i) => i.asset),
    publishProblems: (d) => (!d.text && !d.images.length ? ['is empty'] : []),
  },
  // A short clip to practise along with: loops by default, speed control,
  // "mark done". Prev/next in the player steps through drill + video blocks.
  drill: {
    label: 'Drill',
    clean: (d) => {
      const speed = Number(d.speed);
      const bpm = d.bpm === '' || d.bpm == null ? null : Number(d.bpm);
      return {
        title: str(d.title, 120),
        video: assetRef(d.video),
        text: cleanDoc(d.text),
        loop: bool(d.loop, true),
        speed: [0.5, 0.75, 1].includes(speed) ? speed : 1,
        bpm: Number.isInteger(bpm) && bpm >= 20 && bpm <= 300 ? bpm : null,
      };
    },
    refs: (d) => [d.video],
    publishProblems: (d) => [...(!d.title ? ['needs a title'] : []), ...(!d.video ? ['needs a video'] : [])],
  },
  video: {
    label: 'Video',
    clean: (d) => ({ title: str(d.title, 120), video: assetRef(d.video), caption: str(d.caption, 300) }),
    refs: (d) => [d.video],
    publishProblems: (d) => (!d.video ? ['needs a video'] : []),
  },
  image: {
    label: 'Images',
    clean: (d) => ({ images: imageList(d.images) }),
    refs: (d) => d.images.map((i) => i.asset),
    publishProblems: (d) => (!d.images.length ? ['has no images'] : []),
  },
  // Points into the PDF/book: "see pages 12–15".
  bookref: {
    label: 'Book pages',
    clean: (d) => ({ pages: str(d.pages, 40), note: str(d.note, 300) }),
    refs: () => [],
    publishProblems: (d) => (!d.pages ? ['needs page numbers'] : []),
  },
  tip: {
    label: 'Tip',
    clean: (d) => ({ tone: ['tip', 'note', 'warning'].includes(d.tone) ? d.tone : 'tip', text: cleanDoc(d.text) }),
    refs: () => [],
    publishProblems: (d) => (!d.text ? ['is empty'] : []),
  },
};

export const MAX_BLOCKS = 300;

export function cleanBlocks(list) {
  if (!Array.isArray(list)) throw badRequest('blocks must be a list');
  if (list.length > MAX_BLOCKS) throw badRequest(`A chapter can have at most ${MAX_BLOCKS} blocks — split it into two chapters`);
  const seen = new Set();
  return list.map((b, i) => {
    const t = TYPES[b?.type];
    if (!t) throw badRequest(`Block ${i + 1}: unknown type "${b?.type}"`);
    // Ids are stable forever (progress hangs off them); mint one for new blocks.
    let id = UUID_RE.test(String(b.id || '')) ? String(b.id).toLowerCase() : crypto.randomUUID();
    if (seen.has(id)) id = crypto.randomUUID(); // duplicated block in the editor
    seen.add(id);
    return { id, type: b.type, v: 1, data: t.clean(b.data && typeof b.data === 'object' ? b.data : {}) };
  });
}

export const blockRefs = (blocks) => [...new Set(blocks.flatMap((b) => TYPES[b.type]?.refs(b.data) || []).filter(Boolean))];

export function blockProblems(blocks) {
  return blocks.flatMap((b, i) => (TYPES[b.type]?.publishProblems(b.data) || [])
    .map((p) => ({ blockId: b.id, index: i, message: `${TYPES[b.type].label} block ${i + 1} ${p}` })));
}

export const blockTypeList = () => Object.entries(TYPES).map(([type, t]) => ({ type, label: t.label }));

// Playable = what the drill player steps through.
export const isPlayable = (b) => (b.type === 'drill' || b.type === 'video') && b.data.video;
