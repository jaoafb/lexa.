const MAX_NOTE_LENGTH = 20000;
const MAX_TITLE_LENGTH = 120;
const MAX_QUOTE_LENGTH = 500;
const MAX_TAG_LENGTH = 32;
const MAX_TAGS_PER_ITEM = 12;
const KEY_PATTERN = /^[a-z0-9-]+\/(?:adct-)?\d+(?:-[A-Z0-9]+)*$/;
const MARK_STYLES = new Set(['bold', 'highlight']);

export function normalizeTag(raw) {
 if (typeof raw !== 'string') return '';
 return raw.replace(/^#+/, '').replace(/\s+/g, ' ').trim().slice(0, MAX_TAG_LENGTH);
}

export function tagKey(tag) {
 return normalizeTag(tag).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

export function parseTagsList(raw) {
 const tokens = Array.isArray(raw)
  ? raw
  : typeof raw === 'string'
   ? raw.split(/[,;\n]+/).flatMap(part => {
    const trimmed = part.trim();
    if (!trimmed) return [];
    if (trimmed.includes('#') && !trimmed.startsWith('#') === false) {
     const hashParts = trimmed.split(/\s+(?=#)/);
     if (hashParts.length > 1) return hashParts;
    }
    return [trimmed];
   })
   : [];
 const seen = new Set();
 const result = [];
 for (const token of tokens) {
  const clean = normalizeTag(token);
  if (!clean) continue;
  const k = tagKey(clean);
  if (!k || seen.has(k)) continue;
  seen.add(k);
  result.push(clean);
  if (result.length >= MAX_TAGS_PER_ITEM) break;
 }
 return result;
}

export function validEntryKey(key) {
 return typeof key === 'string' && KEY_PATTERN.test(key);
}

export function formatNoteDateTime(iso) {
 if (!iso) return '';
 const date = new Date(iso);
 if (Number.isNaN(date.getTime()) || date.getTime() === 0) return '';
 const pad = n => String(n).padStart(2, '0');
 return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function formatNoteDate(iso) {
 if (!iso) return '';
 const date = new Date(iso);
 if (Number.isNaN(date.getTime()) || date.getTime() === 0) return '';
 return new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(date);
}

export function defaultNoteTitle(iso = new Date().toISOString()) {
 const formatted = formatNoteDateTime(iso);
 return formatted ? `Anotação Pessoal - ${formatted}` : 'Anotação Pessoal';
}

export function generateNoteId() {
 return `n-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function validIso(value, fallback = new Date(0).toISOString()) {
 return typeof value === 'string' && !Number.isNaN(Date.parse(value)) ? value : fallback;
}

export function normalizeAnchor(raw) {
 if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
 const pIndex = Number(raw.pIndex);
 const start = Number(raw.start);
 const end = Number(raw.end);
 if (!Number.isInteger(pIndex) || pIndex < 0) return null;
 if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end <= start) return null;
 const quote = typeof raw.quote === 'string' ? raw.quote.trim().slice(0, MAX_QUOTE_LENGTH) : '';
 return { pIndex, start, end, quote };
}

function normalizeNoteItem(item, fallbackId) {
 if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
 const text = typeof item.text === 'string' ? item.text.trim().slice(0, MAX_NOTE_LENGTH) : '';
 if (!text) return null;
 const updatedAt = validIso(item.updatedAt);
 const createdAt = validIso(item.createdAt, updatedAt);
 const rawTitle = typeof item.title === 'string' ? item.title.trim().slice(0, MAX_TITLE_LENGTH) : '';
 const title = rawTitle || defaultNoteTitle(createdAt);
 const rawId = typeof item.id === 'string' ? item.id.trim().slice(0, 64) : '';
 const id = rawId || fallbackId;
 const anchor = normalizeAnchor(item.anchor);
 const tags = parseTagsList(item.tags);
 return {
  id,
  title,
  text,
  createdAt,
  updatedAt,
  ...(anchor ? { anchor } : {}),
  ...(tags.length ? { tags } : {}),
 };
}

export function parseNotes(raw) {
 if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
 const result = {};
 for (const [key, entry] of Object.entries(raw)) {
  if (!validEntryKey(key) || !entry || typeof entry !== 'object') continue;
  const rawList = Array.isArray(entry) ? entry : [entry];
  const seen = new Set();
  const normalized = [];
  rawList.forEach((item, index) => {
   const note = normalizeNoteItem(item, `legacy-${index + 1}`);
   if (!note) return;
   let uniqueId = note.id;
   while (seen.has(uniqueId)) uniqueId = `${note.id}-${seen.size + 1}`;
   seen.add(uniqueId);
   normalized.push(uniqueId === note.id ? note : { ...note, id: uniqueId });
  });
  if (normalized.length) result[key] = normalized;
 }
 return result;
}

export function getArticleNotes(notes, key) {
 const list = notes?.[key];
 return Array.isArray(list) ? list : [];
}

export function countNotes(notes) {
 return Object.values(notes || {}).reduce((total, list) => total + (Array.isArray(list) ? list.length : 0), 0);
}

export function addNote(notes, key, { title = '', text = '', anchor = null, tags = [] } = {}, now = new Date().toISOString(), id = generateNoteId()) {
 const cleanText = typeof text === 'string' ? text.trim().slice(0, MAX_NOTE_LENGTH) : '';
 if (!validEntryKey(key) || !cleanText) return { ...(notes || {}) };
 const cleanTitle = typeof title === 'string' ? title.trim().slice(0, MAX_TITLE_LENGTH) : '';
 const validAnchor = normalizeAnchor(anchor);
 const cleanTags = parseTagsList(tags);
 const item = {
  id,
  title: cleanTitle || defaultNoteTitle(now),
  text: cleanText,
  createdAt: now,
  updatedAt: now,
  ...(validAnchor ? { anchor: validAnchor } : {}),
  ...(cleanTags.length ? { tags: cleanTags } : {}),
 };
 const existing = getArticleNotes(notes, key);
 return { ...(notes || {}), [key]: [...existing, item] };
}

export function updateNote(notes, key, id, { title = '', text = '', tags } = {}, now = new Date().toISOString()) {
 const existing = getArticleNotes(notes, key);
 const index = existing.findIndex(item => item.id === id);
 if (index === -1) return { ...(notes || {}) };
 const cleanText = typeof text === 'string' ? text.trim().slice(0, MAX_NOTE_LENGTH) : '';
 if (!cleanText) return deleteNote(notes, key, id);
 const cleanTitle = typeof title === 'string' ? title.trim().slice(0, MAX_TITLE_LENGTH) : '';
 const current = existing[index];
 const nextTags = tags === undefined ? parseTagsList(current.tags) : parseTagsList(tags);
 const updated = {
  ...current,
  title: cleanTitle || defaultNoteTitle(current.createdAt || now),
  text: cleanText,
  updatedAt: now,
 };
 if (nextTags.length) updated.tags = nextTags;
 else delete updated.tags;
 const nextList = existing.slice();
 nextList[index] = updated;
 return { ...(notes || {}), [key]: nextList };
}

export function deleteNote(notes, key, id = null) {
 const next = { ...(notes || {}) };
 if (!id) {
  delete next[key];
  return next;
 }
 const remaining = getArticleNotes(next, key).filter(item => item.id !== id);
 if (remaining.length) next[key] = remaining;
 else delete next[key];
 return next;
}

function normalizeMarkItem(item, fallbackId) {
 if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
 if (!MARK_STYLES.has(item.style)) return null;
 const anchor = normalizeAnchor(item);
 if (!anchor) return null;
 const rawId = typeof item.id === 'string' ? item.id.trim().slice(0, 64) : '';
 const id = rawId || fallbackId;
 const createdAt = validIso(item.createdAt);
 return { id, style: item.style, ...anchor, createdAt };
}

export function parseMarks(raw) {
 if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
 const result = {};
 for (const [key, entry] of Object.entries(raw)) {
  if (!validEntryKey(key) || !Array.isArray(entry)) continue;
  const seen = new Set();
  const normalized = [];
  entry.forEach((item, index) => {
   const mark = normalizeMarkItem(item, `m-${index + 1}`);
   if (!mark) return;
   let uniqueId = mark.id;
   while (seen.has(uniqueId)) uniqueId = `${mark.id}-${seen.size + 1}`;
   seen.add(uniqueId);
   normalized.push(uniqueId === mark.id ? mark : { ...mark, id: uniqueId });
  });
  if (normalized.length) result[key] = normalized;
 }
 return result;
}

export function getArticleMarks(marks, key) {
 const list = marks?.[key];
 return Array.isArray(list) ? list : [];
}

export function toggleMark(marks, key, { style, pIndex, start, end, quote = '' }, now = new Date().toISOString(), id = generateNoteId()) {
 const next = { ...(marks || {}) };
 if (!validEntryKey(key) || !MARK_STYLES.has(style)) return { marks: next, active: false };
 const anchor = normalizeAnchor({ pIndex, start, end, quote });
 if (!anchor) return { marks: next, active: false };
 const existing = getArticleMarks(next, key);
 const overlapping = existing.filter(m => m.style === style && m.pIndex === anchor.pIndex && m.start <= anchor.start && m.end >= anchor.end);
 if (overlapping.length) {
  const remaining = existing.filter(m => !overlapping.includes(m));
  if (remaining.length) next[key] = remaining;
  else delete next[key];
  return { marks: next, active: false };
 }
 next[key] = [...existing, { id, style, ...anchor, createdAt: now }];
 return { marks: next, active: true };
}

export function clearMarksInRange(marks, key, { pIndex, start, end }) {
 const next = { ...(marks || {}) };
 const existing = getArticleMarks(next, key);
 const remaining = existing.filter(m => !(m.pIndex === pIndex && m.start < end && m.end > start));
 if (remaining.length) next[key] = remaining;
 else delete next[key];
 return next;
}

export function parseEntryTags(raw) {
 if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
 const result = {};
 for (const [key, list] of Object.entries(raw)) {
  if (!validEntryKey(key)) continue;
  const tags = parseTagsList(list);
  if (tags.length) result[key] = tags;
 }
 return result;
}

export function getEntryTags(entryTags, key) {
 const list = entryTags?.[key];
 return Array.isArray(list) ? list : [];
}

export function setEntryTags(entryTags, key, rawTags) {
 const next = { ...(entryTags || {}) };
 if (!validEntryKey(key)) return next;
 const tags = parseTagsList(rawTags);
 if (tags.length) next[key] = tags;
 else delete next[key];
 return next;
}

export function allEntryTags(entryTags, notes, key) {
 const combined = [
  ...getEntryTags(entryTags, key),
  ...getArticleNotes(notes, key).flatMap(n => n.tags || []),
 ];
 return parseTagsList(combined);
}

export function collectAllTags(entryTags, notes, saved = []) {
 const keys = new Set([...(saved || []), ...Object.keys(notes || {}), ...Object.keys(entryTags || {})]);
 const counts = new Map();
 for (const key of keys) {
  for (const tag of allEntryTags(entryTags, notes, key)) {
   const k = tagKey(tag);
   const current = counts.get(k);
   if (current) current.count += 1;
   else counts.set(k, { key: k, tag, count: 1 });
  }
 }
 return [...counts.values()].sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag, 'pt-BR'));
}

export function buildBackup({ saved = [], notes = {}, marks = {}, entryTags = {} }, exportedAt = new Date().toISOString()) {
 return {
  schemaVersion: 2,
  app: 'lexa',
  exportedAt,
  saved: [...new Set(saved.filter(validEntryKey))],
  notes: parseNotes(notes),
  marks: parseMarks(marks),
  entryTags: parseEntryTags(entryTags),
 };
}

export function parseBackup(rawText) {
 let data;
 try {
  data = typeof rawText === 'string' ? JSON.parse(rawText) : rawText;
 } catch {
  throw new Error('Arquivo inválido: não foi possível ler o JSON.');
 }
 if (!data || typeof data !== 'object' || Array.isArray(data)) {
  throw new Error('Arquivo de backup inválido.');
 }
 if (![1, 2].includes(data.schemaVersion) || data.app !== 'lexa') {
  throw new Error('Formato de backup não reconhecido pelo Lexa.');
 }
 if (!Array.isArray(data.saved) && (data.notes === undefined || typeof data.notes !== 'object') && (data.marks === undefined || typeof data.marks !== 'object')) {
  throw new Error('O arquivo não contém favoritos nem anotações válidos.');
 }
 const saved = Array.isArray(data.saved) ? [...new Set(data.saved.filter(validEntryKey))] : [];
 const notes = parseNotes(data.notes || {});
 const marks = parseMarks(data.marks || {});
 const entryTags = parseEntryTags(data.entryTags || {});
 return { saved, notes, marks, entryTags };
}

export function mergeBackup(current, incoming) {
 const saved = [...(current.saved || [])];
 let addedSaved = 0;
 for (const key of incoming.saved || []) {
  if (!saved.includes(key)) {
   saved.push(key);
   addedSaved++;
  }
 }
 const notes = parseNotes(current.notes || {});
 let addedNotes = 0;
 let updatedNotes = 0;
 for (const [key, incomingList] of Object.entries(parseNotes(incoming.notes || {}))) {
  const existingList = notes[key] ? notes[key].slice() : [];
  for (const entry of incomingList) {
   const byId = existingList.findIndex(item => item.id === entry.id);
   if (byId !== -1) {
    const existing = existingList[byId];
    const tagsChanged = JSON.stringify(existing.tags || []) !== JSON.stringify(entry.tags || []);
    if ((existing.text !== entry.text || existing.title !== entry.title || tagsChanged) && Date.parse(entry.updatedAt) > Date.parse(existing.updatedAt)) {
     existingList[byId] = entry;
     updatedNotes++;
    }
    continue;
   }
   const sameContent = existingList.some(item => item.title === entry.title && item.text === entry.text);
   if (!sameContent) {
    existingList.push(entry);
    addedNotes++;
   }
  }
  if (existingList.length) notes[key] = existingList;
 }
 const marks = parseMarks(current.marks || {});
 let addedMarks = 0;
 for (const [key, incomingList] of Object.entries(parseMarks(incoming.marks || {}))) {
  const existingList = marks[key] ? marks[key].slice() : [];
  for (const entry of incomingList) {
   const dup = existingList.some(m => m.id === entry.id || (m.style === entry.style && m.pIndex === entry.pIndex && m.start === entry.start && m.end === entry.end));
   if (!dup) {
    existingList.push(entry);
    addedMarks++;
   }
  }
  if (existingList.length) marks[key] = existingList;
 }
 const entryTags = parseEntryTags(current.entryTags || {});
 for (const [key, incomingTags] of Object.entries(parseEntryTags(incoming.entryTags || {}))) {
  entryTags[key] = parseTagsList([...(entryTags[key] || []), ...incomingTags]);
 }
 return { saved, notes, marks, entryTags, addedSaved, addedNotes, updatedNotes, addedMarks };
}
