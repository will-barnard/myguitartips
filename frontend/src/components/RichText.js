// Renders the stored rich-text JSON with Vue render functions — never
// v-html — so nothing a teacher types can run as code. The backend already
// strips unknown nodes and unsafe links; this only knows the same small set.
import { h } from 'vue';
import { RouterLink } from 'vue-router';

function marks(text, list = []) {
  let node = text;
  for (const m of list) {
    if (m.type === 'bold') node = h('strong', node);
    else if (m.type === 'italic') node = h('em', node);
    else if (m.type === 'link') {
      const href = m.attrs?.href || '';
      node = href.startsWith('/')
        ? h(RouterLink, { to: href }, () => node)
        : h('a', { href, target: '_blank', rel: 'noopener noreferrer' }, node);
    }
  }
  return node;
}

function render(n, key) {
  const kids = () => (n.content || []).map((c, i) => render(c, i));
  switch (n.type) {
    case 'text': return marks(n.text, n.marks);
    case 'hardBreak': return h('br', { key });
    case 'paragraph': return h('p', { key }, kids());
    case 'heading': return h(`h${[2, 3, 4].includes(n.attrs?.level) ? n.attrs.level : 3}`, { key }, kids());
    case 'bulletList': return h('ul', { key }, kids());
    case 'orderedList': return h('ol', { key, start: n.attrs?.start }, kids());
    case 'listItem': return h('li', { key }, kids());
    case 'blockquote': return h('blockquote', { key }, kids());
    default: return null;
  }
}

export default {
  name: 'RichText',
  props: { doc: { type: Object, default: null } },
  setup(props) {
    return () => (props.doc?.content?.length ? h('div', { class: 'prose' }, props.doc.content.map((n, i) => render(n, i))) : null);
  },
};
