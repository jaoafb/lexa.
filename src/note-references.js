import {collections,articleById,articleLabel,parseReference} from './data.js';
import {escape,codeHref,formatLegalOrdinals} from './presentation.js';

function escapeRegex(value) {
 return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const ART_NUM = '\\d+(?:\\.\\d{3})*(?:[º°])?(?:\\s*-\\s*[A-Za-z]+)?';
const ART_WORD = '(?:arts?\\.?|artigos?)\\s*(?:n[º°o.]?\\s*)?';

let compiledRefPattern = null;
let collectionsById = null;

function getCollectionsById() {
 if (!collectionsById) collectionsById = new Map(collections.map(c => [c.id, c]));
 return collectionsById;
}

// Lazy-compiled on first note render so laws/sessions without notes pay zero startup regex cost.
function getRefPattern() {
 if (!compiledRefPattern) {
  const aliasList = [...new Set([
   ...collections.map(code => code.short),
   'CF/88',
   'CF88',
   'ADCT',
   'Constituição',
   'Constituicao',
   'SV',
  ])].filter(Boolean).sort((a, b) => b.length - a.length);
  const aliasAlt = aliasList.map(escapeRegex).join('|');
  // Matches:
  // 1) Sigla + Art. N  (e.g. "CC Art. 15", "CF/88, art. 5º", "ADCT art. 1")
  // 2) Art. N [da/do/de] Sigla (e.g. "Art. 15 do CC", "Art. 5º CF", "artigo 186 do CC")
  // 3) SV N / Súmula Vinculante N (e.g. "SV 13", "Súmula Vinculante nº 11")
  // 4) Súmula N STJ/STF/TST & OJ N SDI-1/SDI-2/SDC (e.g. "Súmula 385 STJ", "Súmula 331 do TST", "OJ 394 SDI-1")
  compiledRefPattern = new RegExp(
   `(?<![\\p{L}\\p{N}])(?:`
   + `(?:(${aliasAlt})\\s*,?\\s*${ART_WORD}(${ART_NUM}))`
   + `|(?:${ART_WORD}(${ART_NUM})\\s*(?:(?:da|do|de)\\s+)?(${aliasAlt}))`
   + `|(?:(?:s[uú]mula\\s+vinculante|sv)\\s*(?:n[º°o.]?\\s*)?(\\d+))`
   + `|(?:s[uú]mula\\s*(?:n[º°o.]?\\s*)?(\\d+)\\s*(?:(?:do|da)\\s+)?(?:stj|stf|tst))`
   + `|(?:oj\\s*(?:n[º°o.]?\\s*)?(\\d+)\\s*(?:(?:da|do)\\s+)?(?:s?b?di-?1t?|s?b?di-?2|sdc))`
   + `|(?:oj-(?:sdi1t?|sdi2|sdc)\\s*(\\d+))`
   + `)(?![\\p{L}\\p{N}])`,
   'giu'
  );
 }
 return compiledRefPattern;
}

export function findNoteReferences(text) {
 if (typeof text !== 'string' || !text.trim()) return [];
 const results = [];
 const pattern = getRefPattern();
 const byId = getCollectionsById();
 pattern.lastIndex = 0;
 let match;
 while ((match = pattern.exec(text)) !== null) {
  const raw = match[0];
  const candidate = raw.replace(/,/g, ' ');
  const ref = parseReference(candidate);
  if (!ref || !ref.codeId || !ref.number) continue;
  const code = byId.get(ref.codeId);
  if (!code) continue;
  if (ref.kind === 'article' && code.kind === 'sumulas') continue;
  const articleId = (ref.scope === 'adct' ? 'adct-' : '') + ref.number;
  results.push({
   start: match.index,
   end: match.index + raw.length,
   raw,
   codeId: code.id,
   codeShort: code.short,
   codeName: code.name,
   scope: ref.scope || 'main',
   number: ref.number,
   articleId,
   href: codeHref(code, articleId),
  });
 }
 return results;
}

export function renderNoteTextWithRefs(text) {
 if (typeof text !== 'string' || !text) return '';
 const refs = findNoteReferences(text);
 if (!refs.length) return escape(text);
 let html = '';
 let cursor = 0;
 for (const ref of refs) {
  if (ref.start < cursor) continue;
  html += escape(text.slice(cursor, ref.start));
  html += `<a class="note-ref-link" href="${escape(ref.href)}" data-ref-code="${escape(ref.codeId)}" data-ref-article="${escape(ref.articleId)}" title="Abrir ${escape(ref.codeName)} — ${escape(ref.raw)}">${escape(ref.raw)}</a>`;
  cursor = ref.end;
 }
 html += escape(text.slice(cursor));
 return html;
}

function previewParagraphs(article) {
 if (!article) return [];
 if (Array.isArray(article.paragraphs) && article.paragraphs.length) {
  return article.paragraphs
   .map(p => (p.runs || []).filter(r => !r.deleted).map(r => r.text).join('').trim())
   .filter(Boolean);
 }
 return article.text ? [article.text.trim()] : [];
}

export function setupReferencePreview({ root, loadIndexes, onOpenSide = null }) {
 if (!root) return () => {};
 const popover = document.createElement('div');
 popover.id = 'ref-preview-popover';
 popover.className = 'ref-preview-popover';
 popover.setAttribute('role', 'dialog');
 popover.setAttribute('aria-label', 'Prévia de dispositivo legal');
 popover.hidden = true;
 document.body.append(popover);

 let openTimer = null;
 let closeTimer = null;
 let activeLink = null;
 let requestSeq = 0;

 function hide() {
  clearTimeout(openTimer);
  clearTimeout(closeTimer);
  activeLink = null;
  requestSeq++;
  popover.hidden = true;
 }

 function scheduleHide() {
  clearTimeout(openTimer);
  clearTimeout(closeTimer);
  closeTimer = setTimeout(hide, 180);
 }

 function positionNear(link) {
  const rect = link.getBoundingClientRect();
  popover.hidden = false;
  const box = popover.getBoundingClientRect();
  const left = Math.max(8, Math.min(window.innerWidth - box.width - 8, rect.left + (rect.width - box.width) / 2));
  const top = rect.bottom + 8 + box.height <= window.innerHeight - 8
   ? rect.bottom + 8
   : Math.max(8, rect.top - box.height - 8);
  popover.style.left = `${Math.round(left)}px`;
  popover.style.top = `${Math.round(top)}px`;
 }

 async function showFor(link) {
  const codeId = link.dataset.refCode;
  const articleId = link.dataset.refArticle;
  const code = collections.find(c => c.id === codeId);
  if (!code || !articleId) return;

  activeLink = link;
  const seq = ++requestSeq;
  const href = codeHref(code, articleId);

  if (!code.loaded && !code.searchIndex && typeof loadIndexes === 'function') {
   popover.innerHTML = `<div class="ref-preview-head"><strong>${escape(code.name)}</strong><span>${escape(link.textContent)}</span></div><p class="ref-preview-loading">Carregando prévia…</p>`;
   positionNear(link);
   try {
    await loadIndexes([code]);
   } catch {
    if (seq !== requestSeq) return;
    popover.innerHTML = `<div class="ref-preview-head"><strong>${escape(code.name)}</strong></div><p class="ref-preview-empty">Não foi possível carregar a prévia agora.</p><a class="ref-preview-open" href="${escape(href)}">Abrir ${escape(code.short)} →</a>`;
    positionNear(link);
    return;
   }
  }
  if (seq !== requestSeq || activeLink !== link) return;

  const article = articleById(code, articleId);
  if (!article) {
   popover.innerHTML = `<div class="ref-preview-head"><strong>${escape(code.name)}</strong></div><p class="ref-preview-empty">Dispositivo não encontrado nesta edição.</p><a class="ref-preview-open" href="${escape(codeHref(code))}">Abrir ${escape(code.short)} →</a>`;
   positionNear(link);
   return;
  }

  const label = articleLabel(article);
  const paragraphs = previewParagraphs(article);
  const statusMap = { cancelled: 'Cancelada', pending: 'Pendente de publicação', suspended: 'Suspensa' };
  const statusTag = statusMap[article.status] ? `<small class="ref-preview-status">${statusMap[article.status]}</small>` : '';
 const bodyHtml = paragraphs.length
  ? paragraphs.slice(0, 6).map(p => `<p>${escape(formatLegalOrdinals(p))}</p>`).join('') + (paragraphs.length > 6 ? `<p class="ref-preview-more">+ ${paragraphs.length - 6} parágrafo(s)/inciso(s)…</p>` : '')
  : '<p class="ref-preview-empty">Sem texto disponível para prévia.</p>';

  const splitButton = typeof onOpenSide === 'function'
   ? `<button type="button" class="ref-preview-split" data-ref-split-code="${escape(code.id)}" data-ref-split-article="${escape(article.id)}">Abrir ao lado ◫</button>`
   : '';
  popover.innerHTML = `<div class="ref-preview-head"><strong>${escape(label)}</strong><span>${escape(code.name)}</span></div>${statusTag}<div class="ref-preview-body">${bodyHtml}</div><div class="ref-preview-foot">${splitButton}<a class="ref-preview-open" href="${escape(codeHref(code, article.id))}">Abrir dispositivo →</a></div>`;
  positionNear(link);
 }

 const onEnter = event => {
  const link = event.target?.closest?.('.note-ref-link');
  if (!link || !root.contains(link)) return;
  clearTimeout(closeTimer);
  if (activeLink === link && !popover.hidden) return;
  clearTimeout(openTimer);
  openTimer = setTimeout(() => showFor(link), 150);
 };

 const onLeave = event => {
  const link = event.target?.closest?.('.note-ref-link');
  if (!link || !root.contains(link)) return;
  if (event.relatedTarget && (link.contains(event.relatedTarget) || popover.contains(event.relatedTarget))) return;
  scheduleHide();
 };

 const onKeyDown = event => {
  if (event.key === 'Escape' && !popover.hidden) hide();
 };

 const onClick = event => {
  const splitBtn = event.target?.closest?.('[data-ref-split-code]');
  if (splitBtn && typeof onOpenSide === 'function') {
   event.preventDefault();
   const cId = splitBtn.dataset.refSplitCode;
   const aId = splitBtn.dataset.refSplitArticle;
   hide();
   onOpenSide(cId, aId);
   return;
  }
  if (event.target?.closest?.('.note-ref-link,.ref-preview-open')) hide();
 };

 const onPopoverEnter = () => clearTimeout(closeTimer);
 const onPopoverLeave = event => {
  if (event.relatedTarget && activeLink?.contains(event.relatedTarget)) return;
  scheduleHide();
 };

 root.addEventListener('mouseover', onEnter);
 root.addEventListener('mouseout', onLeave);
 root.addEventListener('focusin', onEnter);
 root.addEventListener('focusout', onLeave);
 root.addEventListener('click', onClick);
 popover.addEventListener('mouseenter', onPopoverEnter);
 popover.addEventListener('mouseleave', onPopoverLeave);
 popover.addEventListener('click', onClick);
 document.addEventListener('keydown', onKeyDown);
 window.addEventListener('scroll', hide, { passive: true });

 return () => {
  hide();
  root.removeEventListener('mouseover', onEnter);
  root.removeEventListener('mouseout', onLeave);
  root.removeEventListener('focusin', onEnter);
  root.removeEventListener('focusout', onLeave);
  root.removeEventListener('click', onClick);
  popover.removeEventListener('mouseenter', onPopoverEnter);
  popover.removeEventListener('mouseleave', onPopoverLeave);
  popover.removeEventListener('click', onClick);
  document.removeEventListener('keydown', onKeyDown);
  window.removeEventListener('scroll', hide);
  popover.remove();
 };
}
