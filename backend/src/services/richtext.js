// Rich text is stored as TipTap/ProseMirror JSON, never HTML, and cleaned
// here on every save: only the node and mark types below survive, links must
// be http(s)/mailto/site-relative. The student pages render this JSON with
// Vue render functions (no v-html), so a teacher can't put script on a page
// even by accident.
import { badRequest } from '../lib/errors.js';

const BLOCK_NODES = new Set(['paragraph', 'heading', 'bulletList', 'orderedList', 'listItem', 'blockquote']);
const MARKS = new Set(['bold', 'italic', 'link']);
const MAX_NODES = 5000;

function cleanHref(href) {
  const h = String(href || '').trim();
  if (/^(https?:|mailto:)/i.test(h) || /^\/(?!\/)/.test(h)) return h.slice(0, 1000);
  return null;
}

function cleanMarks(marks) {
  if (!Array.isArray(marks)) return undefined;
  const out = [];
  for (const m of marks) {
    if (!m || !MARKS.has(m.type)) continue;
    if (m.type === 'link') {
      const href = cleanHref(m.attrs?.href);
      if (href) out.push({ type: 'link', attrs: { href } });
    } else out.push({ type: m.type });
  }
  return out.length ? out : undefined;
}

function cleanNode(n, budget) {
  if (!n || typeof n !== 'object') return null;
  if (--budget.left < 0) throw badRequest('That text is too long');
  if (n.type === 'text') {
    const text = String(n.text ?? '');
    if (!text) return null;
    const marks = cleanMarks(n.marks);
    return marks ? { type: 'text', text, marks } : { type: 'text', text };
  }
  if (n.type === 'hardBreak') return { type: 'hardBreak' };
  if (!BLOCK_NODES.has(n.type)) {
    // Unknown wrapper: keep its text content rather than dropping words.
    return null;
  }
  const out = { type: n.type };
  if (n.type === 'heading') {
    const level = Number(n.attrs?.level);
    out.attrs = { level: [2, 3, 4].includes(level) ? level : 3 };
  }
  if (n.type === 'orderedList' && Number.isInteger(n.attrs?.start) && n.attrs.start > 1) out.attrs = { start: n.attrs.start };
  const content = Array.isArray(n.content) ? n.content.map((c) => cleanNode(c, budget)).filter(Boolean) : [];
  if (content.length) out.content = content;
  return out;
}

// Returns a clean doc, or null for empty input.
export function cleanDoc(doc) {
  if (doc == null || doc === '') return null;
  if (typeof doc !== 'object' || doc.type !== 'doc') throw badRequest('Rich text must be a document');
  const budget = { left: MAX_NODES };
  const content = (Array.isArray(doc.content) ? doc.content : []).map((c) => cleanNode(c, budget)).filter(Boolean);
  if (!content.length) return null;
  return { type: 'doc', content };
}

export function plainText(doc, max = 300) {
  const parts = [];
  const walk = (n) => {
    if (!n) return;
    if (n.type === 'text') parts.push(n.text);
    else if (Array.isArray(n.content)) { n.content.forEach(walk); parts.push(' '); }
  };
  walk(doc);
  const s = parts.join('').replace(/\s+/g, ' ').trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

// A doc holding plain paragraphs, for seeding/placeholder text.
export const docFromText = (text) => ({
  type: 'doc',
  content: String(text).split(/\n{2,}/).map((p) => ({ type: 'paragraph', content: [{ type: 'text', text: p }] })),
});
