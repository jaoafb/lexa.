/**
 * Visual-only text selection anchoring and DOM decoration for personal marks
 * (bold, highlight) and selection-linked notes. Official legal text is never mutated.
 */

function offsetInParagraph(paragraph, targetNode, targetOffset) {
 const range = document.createRange();
 range.selectNodeContents(paragraph);
 range.setEnd(targetNode, targetOffset);
 return range.toString().length;
}

export function captureSelectionAnchor(root) {
 const sel = window.getSelection();
 if (!sel || sel.isCollapsed || sel.rangeCount === 0) return null;
 const range = sel.getRangeAt(0);
 const quote = sel.toString();
 if (!quote || !quote.trim()) return null;

 const startEl = range.startContainer.nodeType === Node.TEXT_NODE ? range.startContainer.parentElement : range.startContainer;
 const endEl = range.endContainer.nodeType === Node.TEXT_NODE ? range.endContainer.parentElement : range.endContainer;
 const startPara = startEl?.closest?.('.legal-unit[data-p-index]');
 const endPara = endEl?.closest?.('.legal-unit[data-p-index]');
 if (!startPara || startPara !== endPara) return null;
 if (!root.contains(startPara)) return null;

 const articleEl = startPara.closest('.article[id^="art-"]');
 if (!articleEl) return null;

 const pIndex = Number(startPara.dataset.pIndex);
 const start = offsetInParagraph(startPara, range.startContainer, range.startOffset);
 const end = offsetInParagraph(startPara, range.endContainer, range.endOffset);
 if (end <= start) return null;

 const rect = range.getBoundingClientRect();
 return {
  articleId: articleEl.id.slice(4),
  pIndex,
  start,
  end,
  quote: quote.trim().slice(0, 500),
  rect,
 };
}

function collectTextNodes(paragraph) {
 const nodes = [];
 const walker = document.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT);
 let offset = 0;
 let node;
 while ((node = walker.nextNode())) {
  const len = node.nodeValue.length;
  if (len > 0) nodes.push({ node, start: offset, end: offset + len });
  offset += len;
 }
 return nodes;
}

export function decorateArticleMarks(articleEl, marks = [], notes = []) {
 if (!articleEl) return;
 const byParagraph = new Map();
 const addRange = (pIndex, item) => {
  if (!byParagraph.has(pIndex)) byParagraph.set(pIndex, []);
  byParagraph.get(pIndex).push(item);
 };

 for (const m of marks) {
  addRange(m.pIndex, { start: m.start, end: m.end, style: m.style, markId: m.id });
 }
 for (const n of notes) {
  if (n.anchor) {
   addRange(n.anchor.pIndex, { start: n.anchor.start, end: n.anchor.end, noteId: n.id });
  }
 }

 for (const [pIndex, items] of byParagraph.entries()) {
  const paragraph = articleEl.querySelector(`.legal-unit[data-p-index="${pIndex}"]`);
  if (!paragraph) continue;
  const textNodes = collectTextNodes(paragraph);
  if (!textNodes.length) continue;

  for (const { node, start: nodeStart, end: nodeEnd } of textNodes) {
   const overlapping = items.filter(it => it.start < nodeEnd && it.end > nodeStart);
   if (!overlapping.length) continue;

   const cuts = new Set([nodeStart, nodeEnd]);
   for (const it of overlapping) {
    cuts.add(Math.max(nodeStart, it.start));
    cuts.add(Math.min(nodeEnd, it.end));
   }
   const points = [...cuts].sort((a, b) => a - b);
   const fragment = document.createDocumentFragment();
   const raw = node.nodeValue;

   for (let i = 0; i < points.length - 1; i++) {
    const segStart = points[i];
    const segEnd = points[i + 1];
    if (segEnd <= segStart) continue;
    const text = raw.slice(segStart - nodeStart, segEnd - nodeStart);
    const covering = overlapping.filter(it => it.start <= segStart && it.end >= segEnd);
    if (!covering.length) {
     fragment.append(document.createTextNode(text));
     continue;
    }
    const span = document.createElement('span');
    span.className = 'user-mark';
    span.dataset.studyAnchors = JSON.stringify(covering.map(item=>item.noteId?['note',item.noteId]:['mark',item.markId]));
    const hasBold = covering.some(it => it.style === 'bold');
    const hasHighlight = covering.some(it => it.style === 'highlight');
    const noteIds = [...new Set(covering.map(it => it.noteId).filter(Boolean))];
    if (hasBold) span.classList.add('user-mark-bold');
    if (hasHighlight) span.classList.add('user-mark-highlight');
    if (noteIds.length) {
     span.classList.add('user-mark-note');
     span.dataset.linkedNotes = noteIds.join(' ');
     span.title = noteIds.length > 1 ? 'Trecho com anotações pessoais (clique para ver)' : 'Trecho com anotação pessoal (clique para ver)';
    }
    span.textContent = text;
    fragment.append(span);
   }
   node.parentNode.replaceChild(fragment, node);
  }
 }
}

export function highlightLinkedNotes(articleEl, activeNoteIds) {
 if (!articleEl) return;
 const activeSet = activeNoteIds instanceof Set ? activeNoteIds : new Set(activeNoteIds || []);
 articleEl.querySelectorAll('.user-mark-note').forEach(span => {
  const ids = (span.dataset.linkedNotes || '').split(' ').filter(Boolean);
  span.classList.toggle('user-mark-active', ids.some(id => activeSet.has(id)));
 });
}
