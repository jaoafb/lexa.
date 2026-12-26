import test from 'node:test';
import assert from 'node:assert/strict';
import {
 findNoteReferences,
 renderNoteTextWithRefs,
} from '../../src/note-references.js';
import { formatLegalOrdinals } from '../../src/presentation.js';
import {
 parseNotes,
 addNote,
 updateNote,
 deleteNote,
 defaultNoteTitle,
 countNotes,
 parseMarks,
 toggleMark,
 clearMarksInRange,
 parseTagsList,
 setEntryTags,
 allEntryTags,
 collectAllTags,
 buildBackup,
 parseBackup,
 mergeBackup,
} from '../../src/user-notes.js';

test('parseNotes valida chaves, migra formato legado v1 e descarta entradas corrompidas', () => {
 const parsed = parseNotes({
  'cf/5': { text: '  Nota legada v1  ', updatedAt: '2026-12-22T14:30:00.000Z' },
  'civil/2': [
   { id: 'n1', title: 'Nascituro', text: 'Teoria concepcionista', createdAt: '2026-12-22T11:00:00.000Z', updatedAt: '2026-12-22T11:00:00.000Z' },
   { id: 'n2', title: '', text: 'Sem título personalizado', createdAt: '2026-12-22T12:15:00.000Z', updatedAt: '2026-12-22T12:15:00.000Z' },
   { id: 'n3', title: 'Vazia', text: '   ' },
  ],
  'penal/121': { text: '   ', updatedAt: '2026-12-22T10:00:00.000Z' },
  'javascript:alert(1)/1': { text: 'x', updatedAt: '2026-12-22T10:00:00.000Z' },
 });
 assert.deepEqual(Object.keys(parsed), ['cf/5', 'civil/2']);
 assert.equal(parsed['cf/5'].length, 1);
 assert.equal(parsed['cf/5'][0].text, 'Nota legada v1');
 assert.match(parsed['cf/5'][0].title, /^Anotação Pessoal - \d{2}\/\d{2}\/\d{4} \d{2}:\d{2}$/);
 assert.equal(parsed['civil/2'].length, 2);
 assert.equal(parsed['civil/2'][0].title, 'Nascituro');
 assert.match(parsed['civil/2'][1].title, /^Anotação Pessoal - \d{2}\/\d{2}\/\d{4} \d{2}:\d{2}$/);
 assert.equal(countNotes(parsed), 3);
});

test('addNote, updateNote e deleteNote suportam múltiplas anotações no mesmo artigo sem mutar', () => {
 const initial = {};
 const t1 = '2026-12-22T13:05:00.000Z';
 const t2 = '2026-12-22T14:20:00.000Z';
 const s1 = addNote(initial, 'civil/2', { title: 'Doutrina', text: 'Nota 1' }, t1, 'id-1');
 assert.deepEqual(initial, {});
 const s2 = addNote(s1, 'civil/2', { title: '', text: 'Nota 2' }, t2, 'id-2');
 assert.equal(s2['civil/2'].length, 2);
 assert.equal(s2['civil/2'][0].title, 'Doutrina');
 assert.equal(s2['civil/2'][1].title, defaultNoteTitle(t2));

 const s3 = updateNote(s2, 'civil/2', 'id-1', { title: 'Doutrina atualizada', text: 'Nota 1 revista' }, '2026-12-22T15:00:00.000Z');
 assert.equal(s3['civil/2'][0].title, 'Doutrina atualizada');
 assert.equal(s3['civil/2'][0].text, 'Nota 1 revista');

 const s4 = deleteNote(s3, 'civil/2', 'id-1');
 assert.equal(s4['civil/2'].length, 1);
 assert.equal(s4['civil/2'][0].id, 'id-2');

 const s5 = deleteNote(s4, 'civil/2');
 assert.equal(s5['civil/2'], undefined);
});

test('buildBackup e parseBackup preservam múltiplas anotações, aceitam v1 e rejeitam inválidos', () => {
 const notes = addNote({}, 'cf/5', { title: 'Direitos', text: 'Resumo' }, '2026-12-22T10:00:00.000Z', 'n1');
 const backup = buildBackup({ saved: ['cf/5', 'invalido'], notes }, '2026-12-22T12:00:00.000Z');
 assert.equal(backup.schemaVersion, 2);
 assert.deepEqual(backup.saved, ['cf/5']);

 const restored = parseBackup(JSON.stringify(backup));
 assert.equal(restored.notes['cf/5'][0].title, 'Direitos');

 const legacyV1 = parseBackup(JSON.stringify({
  schemaVersion: 1,
  app: 'lexa',
  saved: ['penal/121'],
  notes: { 'penal/121': { text: 'Legado', updatedAt: '2026-12-20T10:00:00.000Z' } },
 }));
 assert.equal(legacyV1.notes['penal/121'][0].text, 'Legado');

 assert.throws(() => parseBackup('não é json'), /JSON/);
 assert.throws(() => parseBackup(JSON.stringify({ schemaVersion: 99, app: 'lexa' })), /não reconhecido/);
});

test('mergeBackup combina múltiplas anotações sem perder dados locais nem duplicar', () => {
 const current = {
  saved: ['cf/5'],
  notes: {
   'cf/5': [
    { id: 'n1', title: 'Local 1', text: 'Texto antigo', createdAt: '2026-12-20T10:00:00.000Z', updatedAt: '2026-12-20T10:00:00.000Z' },
   ],
  },
 };
 const incoming = {
  saved: ['cf/5', 'civil/2'],
  notes: {
   'cf/5': [
    { id: 'n1', title: 'Local 1', text: 'Texto mais novo', createdAt: '2026-12-20T10:00:00.000Z', updatedAt: '2026-12-22T10:00:00.000Z' },
    { id: 'n2', title: 'Segunda nota', text: 'Mais jurisprudência', createdAt: '2026-12-22T11:00:00.000Z', updatedAt: '2026-12-22T11:00:00.000Z' },
   ],
   'civil/2': [
    { id: 'n3', title: 'Nascituro', text: 'Art. 2º CC', createdAt: '2026-12-22T12:00:00.000Z', updatedAt: '2026-12-22T12:00:00.000Z' },
   ],
  },
 };
 const merged = mergeBackup(current, incoming);
 assert.deepEqual(merged.saved, ['cf/5', 'civil/2']);
 assert.equal(merged.addedSaved, 1);
 assert.equal(merged.updatedNotes, 1);
 assert.equal(merged.addedNotes, 2);
 assert.equal(merged.notes['cf/5'].length, 2);
 assert.equal(merged.notes['cf/5'][0].text, 'Texto mais novo');
 assert.equal(merged.notes['civil/2'].length, 1);
});

test('toggleMark, clearMarksInRange, anchor em notas e backup de marcações funcionam corretamente', () => {
 const now = '2026-12-22T14:00:00.000Z';
 const r1 = toggleMark({}, 'civil/2', { style: 'bold', pIndex: 0, start: 0, end: 12, quote: 'A personalidade' }, now, 'm1');
 assert.equal(r1.active, true);
 assert.equal(r1.marks['civil/2'].length, 1);

 const r2 = toggleMark(r1.marks, 'civil/2', { style: 'highlight', pIndex: 0, start: 5, end: 20, quote: 'personalidade' }, now, 'm2');
 assert.equal(r2.active, true);
 assert.equal(r2.marks['civil/2'].length, 2);

 // Toggle bold off on the same range
 const r3 = toggleMark(r2.marks, 'civil/2', { style: 'bold', pIndex: 0, start: 0, end: 12, quote: 'A personalidade' }, now);
 assert.equal(r3.active, false);
 assert.equal(r3.marks['civil/2'].length, 1);
 assert.equal(r3.marks['civil/2'][0].style, 'highlight');

 // Clear remaining mark
 const cleared = clearMarksInRange(r3.marks, 'civil/2', { pIndex: 0, start: 6, end: 10 });
 assert.equal(cleared['civil/2'], undefined);

 // Note with anchor + backup/merge
 const notes = addNote({}, 'civil/2', {
  title: 'Nascituro',
  text: 'Direitos desde a concepção',
  anchor: { pIndex: 0, start: 40, end: 70, quote: 'direitos do nascituro' },
 }, now, 'n-anchor');
 assert.equal(notes['civil/2'][0].anchor.quote, 'direitos do nascituro');

 const backup = buildBackup({ saved: [], notes, marks: r2.marks }, now);
 const parsed = parseBackup(JSON.stringify(backup));
 assert.equal(parsed.marks['civil/2'].length, 2);
 const merged = mergeBackup({ saved: [], notes: {}, marks: {} }, parsed);
 assert.equal(merged.addedMarks, 2);
 assert.equal(merged.notes['civil/2'][0].anchor.start, 40);
});

test('findNoteReferences e renderNoteTextWithRefs detectam menções naturais e escapam HTML', () => {
 const sample = 'Ver (CC Art. 15), Art. 5º da CF, CP art. 121, SV 13, ADCT art. 1 e <script>alert(1)</script>.';
 const refs = findNoteReferences(sample);
 assert.deepEqual(
  refs.map(r => `${r.codeId}/${r.articleId}`),
  ['civil/15', 'cf/5', 'penal/121', 'sv/13', 'cf/adct-1'],
 );
 const html = renderNoteTextWithRefs(sample);
 assert.match(html, /<a class="note-ref-link" href="#\/civil\/15"[^>]*>CC Art\. 15<\/a>/);
 assert.match(html, /<a class="note-ref-link" href="#\/sv\/13"[^>]*>SV 13<\/a>/);
 assert.doesNotMatch(html, /<script>/);
 assert.match(html, /&lt;script&gt;/);
 // Texto comum sem referência não vira link
 assert.deepEqual(findNoteReferences('Revisar prova dia 15/12 às 10h.'), []);
});

test('tags personalizadas em anotações, favoritos e backup funcionam sem duplicação', () => {
 assert.deepEqual(parseTagsList('#OAB, oab, Prova Civil; #prazos'), ['OAB', 'Prova Civil', 'prazos']);
 const now = '2026-12-23T12:00:00.000Z';
 const notes = addNote({}, 'cf/5', { title: 'Direitos', text: 'Resumo', tags: ['#OAB', 'Constitucional'] }, now, 't1');
 assert.deepEqual(notes['cf/5'][0].tags, ['OAB', 'Constitucional']);

 const entryTags = setEntryTags({}, 'cf/1', ['OAB', 'Princípios']);
 assert.deepEqual(allEntryTags(entryTags, notes, 'cf/5'), ['OAB', 'Constitucional']);
 const summary = collectAllTags(entryTags, notes, ['cf/1']);
 assert.equal(summary[0].tag, 'OAB');
 assert.equal(summary[0].count, 2);

 const backup = buildBackup({ saved: ['cf/1'], notes, marks: {}, entryTags }, now);
 const parsed = parseBackup(JSON.stringify(backup));
 assert.deepEqual(parsed.entryTags['cf/1'], ['OAB', 'Princípios']);
 const merged = mergeBackup({ saved: [], notes: {}, marks: {}, entryTags: { 'cf/1': ['Revisão'] } }, parsed);
 assert.deepEqual(merged.entryTags['cf/1'], ['Revisão', 'OAB', 'Princípios']);
});

test('formatLegalOrdinals corrige ordinais 1º–9º sem alterar artigos cardinais ou texto comum', () => {
 assert.equal(formatLegalOrdinals('Art. 1 o Toda pessoa é capaz.'), 'Art. 1º Toda pessoa é capaz.');
 assert.equal(formatLegalOrdinals('Art. 1o O processo penal reger-se-á'), 'Art. 1º O processo penal reger-se-á');
 assert.equal(formatLegalOrdinals('Art. 3o-A. O processo penal terá estrutura acusatória.'), 'Art. 3º-A. O processo penal terá estrutura acusatória.');
 assert.equal(formatLegalOrdinals('§ 3 o Nos casos previstos no art. 2 o , aplica-se:'), '§ 3º Nos casos previstos no art. 2º , aplica-se:');
 assert.equal(formatLegalOrdinals('Art. 10. A validade.'), 'Art. 10. A validade.');
});
