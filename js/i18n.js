'use strict';
/* Bahasa tampilan: Indonesia (bawaan; bahasa sumber di kode) atau English.
   Saat English dipilih, teks yang tampil diterjemahkan lewat kamus I18N_EN (js/i18n-en.js): cocok persis,
   atau pola dengan {} untuk bagian yang berubah (angka, nama playlist, dll.). Judul lagu, nama artis,
   dan lirik tidak diterjemahkan. */

const LANG = store.get('lang', 'id') === 'en' ? 'en' : 'id';
const LOCALE = LANG === 'en' ? 'en-US' : 'id-ID';
document.documentElement.lang = LANG;

const squash = (s) => s.replace(/\s+/g, ' ').trim();
const trExact = new Map();
const trPatterns = new Map(); // huruf pertama kunci ('' bila diawali {}) -> [[regex, english]]

if (LANG === 'en') {
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  for (const [id, en] of Object.entries(window.I18N_EN || {})) {
    const k = squash(id);
    if (!k.includes('{}')) { trExact.set(k, en); continue; }
    const re = new RegExp(`^${k.split('{}').map(esc).join('([\\s\\S]*?)')}$`);
    const head = k.startsWith('{}') ? '' : k[0];
    if (!trPatterns.has(head)) trPatterns.set(head, []);
    trPatterns.get(head).push([re, en]);
  }
}

function trPattern(k) {
  for (const list of [trPatterns.get(k[0]), trPatterns.get('')]) {
    if (!list) continue;
    for (const [re, en] of list) {
      const m = re.exec(k);
      if (!m) continue;
      let i = 0;
      // Bagian yang berubah hanya diterjemahkan bila cocok persis (mis. "✨ Acak Pintar •"), bukan nama buatan pengguna
      return en.replace(/\{\}/g, () => { const part = m[++i] ?? ''; return trExact.get(squash(part)) ?? part; });
    }
  }
  return undefined;
}

function tr(s) {
  if (LANG !== 'en' || typeof s !== 'string' || !/[A-Za-z]/.test(s)) return s;
  const k = squash(s);
  const out = trExact.get(k) ?? trPattern(k);
  if (out === undefined) return s;
  return /^\s*/.exec(s)[0] + out + /\s*$/.exec(s)[0];
}

/* ---------- Terjemahan tampilan otomatis ---------- */

const TR_ATTRS = ['title', 'aria-label', 'placeholder', 'alt'];
// Isi buatan pengguna/katalog yang tidak boleh diterjemahkan
const TR_SKIP = 'script, style, textarea, [data-no-tr], .lyr-line, .card-line, .k-line, .track .meta, .album-col, #np-big-title, #np-big-artist, .now .meta, .lyrics-head .meta';

function trText(n) {
  const v = n.data;
  const t = tr(v);
  if (t !== v) n.data = t;
}

function trAttrs(node) {
  for (const a of TR_ATTRS) {
    const v = node.getAttribute(a);
    if (!v) continue;
    const t = tr(v);
    if (t !== v) node.setAttribute(a, t);
  }
}

function trTree(root) {
  if (root.nodeType === 3) {
    if (!root.parentElement?.closest(TR_SKIP)) trText(root);
    return;
  }
  if (root.nodeType !== 1 || root.closest(TR_SKIP)) return;
  trAttrs(root);
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (n.nodeType === 1 && n.matches(TR_SKIP) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  while (walker.nextNode()) {
    const n = walker.currentNode;
    if (n.nodeType === 3) trText(n);
    else trAttrs(n);
  }
}

if (LANG === 'en') {
  const nativeConfirm = window.confirm.bind(window);
  window.confirm = (msg) => nativeConfirm(tr(String(msg)));
  trTree(document.body);
  // Dijalankan sebagai microtask sebelum layar digambar, jadi teks Indonesia tidak sempat terlihat
  new MutationObserver((muts) => {
    for (const m of muts) {
      if (m.type === 'childList') m.addedNodes.forEach(trTree);
      else if (m.type === 'characterData') trTree(m.target);
      else if (!m.target.closest(TR_SKIP)) {
        const v = m.target.getAttribute(m.attributeName);
        const t = v && tr(v);
        if (t && t !== v) m.target.setAttribute(m.attributeName, t);
      }
    }
  }).observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: TR_ATTRS });
}

function setLang(lang) {
  const next = lang === 'en' ? 'en' : 'id';
  if (next === LANG) return;
  store.set('lang', next);
  toast(next === 'en' ? 'Language changed, reloading…' : 'Bahasa diganti, memuat ulang…');
  setTimeout(() => location.reload(), 600);
}
