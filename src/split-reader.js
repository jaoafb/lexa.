import {collections,articleById,articleLabel,parseReference,normalize} from './data.js';
import {searchArticle} from './search-index.js';
import {escape,codeHref,formatLegalOrdinals} from './presentation.js';

const WINDOW_SIZE = 25;

function poolFor(code) {
 if (!code) return [];
 if (code.loaded && Array.isArray(code.articles)) return code.articles;
 if (code.searchIndex?.articles) return code.searchIndex.articles.map(entry => searchArticle(entry, code.searchIndex));
 return [];
}

function renderArticleCard(code, article, isTarget) {
 const label = articleLabel(article);
 const statusMap = { cancelled: 'Cancelada', pending: 'Pendente de publicação', suspended: 'Suspensa' };
 const statusHtml = statusMap[article.status] ? `<small class="split-status">${statusMap[article.status]}</small>` : '';
 const titleHtml = article.title ? `<h4 class="split-article-title">${escape(article.title)}</h4>` : '';
 const paragraphs = Array.isArray(article.paragraphs) && article.paragraphs.length
  ? article.paragraphs.map(p => `<p>${(p.runs || []).map(r => r.deleted ? `<del>${escape(formatLegalOrdinals(r.text))}</del>` : escape(formatLegalOrdinals(r.text))).join('')}</p>`).join('')
  : `<p>${escape(formatLegalOrdinals(article.text || ''))}</p>`;
 return `<article class="split-article${isTarget ? ' is-target' : ''}" data-split-art="${escape(article.id)}"><div class="split-article-head"><strong>${escape(label)}</strong><a href="${escape(codeHref(code, article.id))}" data-split-open-main="${escape(codeHref(code, article.id))}">Abrir principal ↗</a></div>${statusHtml}${titleHtml}<div class="split-article-body">${paragraphs}</div></article>`;
}

export function setupSplitReader({ root, currentCode, loadIndexes, toast }) {
 let pane = null;
 let titleEl, openFullEl, closeBtn, jumpForm, jumpInput, lawSelect, contentEl, pagerEl, prevBtn, nextBtn, rangeLabel;
 let activeCode = null;
 let targetArticleId = null;
 let windowStart = 0;
 let reqSeq = 0;
 let onStateChange = () => {};

 function ensurePane() {
  if (pane) return;
  pane = document.createElement('section');
  pane.id = 'split-reader-pane';
  pane.className = 'split-reader-pane';
  pane.setAttribute('aria-label', 'Leitura comparada');
  pane.hidden = true;
  pane.innerHTML = `<div class="split-header"><div class="split-heading"><span class="split-eyebrow">Leitura comparada</span><strong id="split-law-title">Escolha uma legislação</strong></div><div class="split-header-actions"><a id="split-open-full" class="split-open-full" href="#" hidden>Tela cheia ↗</a><button type="button" id="split-close" aria-label="Fechar leitura comparada">Fechar ×</button></div></div><form id="split-jump-form" class="split-jump-bar"><label class="sr-only" for="split-jump-input">Ir para lei ou artigo na leitura comparada</label><input id="split-jump-input" type="search" placeholder="Ir para: CC 15, CF 5, CPC 319, SV 13…" autocomplete="off"><button type="submit">Ir</button></form><div class="split-law-picker"><label class="sr-only" for="split-law-select">Selecionar legislação</label><select id="split-law-select"><option value="">Selecionar legislação…</option>${collections.map(c => `<option value="${escape(c.id)}">${escape(c.short)} — ${escape(c.name)}</option>`).join('')}</select></div><div id="split-content" class="split-content" tabindex="0"></div><div id="split-pager" class="split-pager" hidden><button type="button" id="split-prev">← Anteriores</button><span id="split-range-label"></span><button type="button" id="split-next">Próximos →</button></div>`;
  document.body.append(pane);

  titleEl = pane.querySelector('#split-law-title');
  openFullEl = pane.querySelector('#split-open-full');
  closeBtn = pane.querySelector('#split-close');
  jumpForm = pane.querySelector('#split-jump-form');
  jumpInput = pane.querySelector('#split-jump-input');
  lawSelect = pane.querySelector('#split-law-select');
  contentEl = pane.querySelector('#split-content');
  pagerEl = pane.querySelector('#split-pager');
  prevBtn = pane.querySelector('#split-prev');
  nextBtn = pane.querySelector('#split-next');
  rangeLabel = pane.querySelector('#split-range-label');

  closeBtn.onclick = () => close();
  openFullEl.onclick = () => close();
  prevBtn.onclick = () => {
   windowStart = Math.max(0, windowStart - WINDOW_SIZE);
   renderList(false);
  };
  nextBtn.onclick = () => {
   const pool = poolFor(activeCode);
   windowStart = Math.min(Math.max(0, pool.length - WINDOW_SIZE), windowStart + WINDOW_SIZE);
   renderList(false);
  };
  lawSelect.onchange = () => {
   if (lawSelect.value) openRef(lawSelect.value, null);
  };
  jumpForm.onsubmit = event => {
   event.preventDefault();
   const raw = jumpInput.value.trim();
   if (!raw) return;
   const ref = parseReference(raw);
   if (ref) {
    const targetCodeId = ref.codeId || activeCode?.id || currentCode?.id;
    const targetId = (ref.scope === 'adct' ? 'adct-' : '') + ref.number;
    if (targetCodeId) {
     openRef(targetCodeId, targetId);
     return;
    }
   }
   const q = normalize(raw);
   const byLaw = collections.find(c => normalize(c.short) === q || normalize(c.name).includes(q));
   if (byLaw) {
    openRef(byLaw.id, null);
    return;
   }
   toast?.('Referência não reconhecida. Ex.: CC 15, CF 5, SV 13.');
  };
  contentEl.addEventListener('click', event => {
   if (event.target?.closest?.('[data-split-open-main]')) close();
  });
 }

 function setOpen(open) {
  if (open) ensurePane();
  if (!pane) return;
  pane.hidden = !open;
  document.body.classList.toggle('split-reading-active', open);
  onStateChange(open);
 }

 function close() {
  setOpen(false);
 }

 function renderList(scrollToTarget = false) {
  ensurePane();
  if (!activeCode) {
   titleEl.textContent = 'Escolha uma legislação';
   openFullEl.hidden = true;
   pagerEl.hidden = true;
   contentEl.innerHTML = '<p class="split-empty">Digite uma referência acima (como <strong>CC 15</strong>, <strong>CF 5</strong> ou <strong>SV 13</strong>) ou escolha uma norma na lista para ler lado a lado.</p>';
   return;
  }
  const pool = poolFor(activeCode);
  titleEl.textContent = `${activeCode.short} · ${activeCode.name}`;
  lawSelect.value = activeCode.id;
  const fullHref = codeHref(activeCode, targetArticleId || undefined);
  openFullEl.href = fullHref;
  openFullEl.hidden = false;

  if (!pool.length) {
   pagerEl.hidden = true;
   contentEl.innerHTML = '<p class="split-empty">Nenhum dispositivo disponível para exibição nesta norma.</p>';
   return;
  }

  windowStart = Math.max(0, Math.min(windowStart, Math.max(0, pool.length - 1)));
  const slice = pool.slice(windowStart, windowStart + WINDOW_SIZE);
  contentEl.innerHTML = slice.map(article => renderArticleCard(activeCode, article, article.id === targetArticleId)).join('');

  const endIdx = Math.min(windowStart + slice.length, pool.length);
  pagerEl.hidden = pool.length <= WINDOW_SIZE;
  rangeLabel.textContent = `${windowStart + 1}–${endIdx} de ${pool.length}`;
  prevBtn.disabled = windowStart === 0;
  nextBtn.disabled = endIdx >= pool.length;

  if (scrollToTarget && targetArticleId) {
   requestAnimationFrame(() => {
    const el = contentEl.querySelector(`[data-split-art="${CSS.escape(targetArticleId)}"]`);
    if (el) el.scrollIntoView({ block: 'start', behavior: 'instant' });
    else contentEl.scrollTop = 0;
   });
  } else {
   contentEl.scrollTop = 0;
  }
 }

 async function openRef(codeId, articleId = null) {
  ensurePane();
  const code = collections.find(c => c.id === codeId);
  if (!code) {
   setOpen(true);
   renderList(false);
   return;
  }
  const seq = ++reqSeq;
  activeCode = code;
  targetArticleId = articleId || null;
  setOpen(true);
  titleEl.textContent = `${code.short} · ${code.name}`;
  lawSelect.value = code.id;

  if (!code.loaded && !code.searchIndex && typeof loadIndexes === 'function') {
   contentEl.innerHTML = `<p class="split-empty">Carregando ${escape(code.name)}…</p>`;
   pagerEl.hidden = true;
   try {
    await loadIndexes([code]);
   } catch {
    if (seq !== reqSeq) return;
    contentEl.innerHTML = `<p class="split-empty">Não foi possível carregar ${escape(code.name)} agora.</p>`;
    return;
   }
  }
  if (seq !== reqSeq) return;

  const pool = poolFor(code);
  if (articleId) {
   const resolved = articleById(code, articleId);
   const resolvedId = resolved?.id || articleId;
   targetArticleId = resolvedId;
   const idx = pool.findIndex(a => a.id === resolvedId);
   windowStart = idx >= 0 ? Math.max(0, idx - 2) : 0;
  } else {
   windowStart = 0;
  }
  renderList(Boolean(articleId));
 }

 function toggleEmpty() {
  if (pane && !pane.hidden) {
   close();
   return;
  }
  setOpen(true);
  if (!activeCode) {
   renderList(false);
   jumpInput.focus();
  }
 }

 const onKeyDown = event => {
  if (event.key === 'Escape' && pane && !pane.hidden && pane.contains(document.activeElement)) {
   close();
  }
 };
 document.addEventListener('keydown', onKeyDown);

 return {
  openRef,
  toggleEmpty,
  close,
  get isOpen() { return Boolean(pane && !pane.hidden); },
  onChange(fn) { onStateChange = fn; },
  cleanup() {
   document.removeEventListener('keydown', onKeyDown);
   document.body.classList.remove('split-reading-active');
   pane?.remove();
  },
 };
}
