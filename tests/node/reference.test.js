import test from 'node:test';
import assert from 'node:assert/strict';
import {collections,parseReference,searchLibraryReferences,searchLibraryCollections,searchArticles} from '../../src/data.js';

test('biblioteca resolve referências, artigos agrupados e identidades CF/ADCT/SV',()=>{
 const cases=[
  ['Art. 60 CF','cf','60'],
  ['Art. 186 CC','civil','186'],
  ['artigo 186 do Código Civil','civil','186'],
  ['Art. 1.022 CPC','cpc','1022'],
  ['art 1.723 cc','civil','1723'],
  ['art 5, cf','cf','5'],
  ['cf, art. 5','cf','5'],
  ['art 5 inciso x cf','cf','5'],
  ['art 5, X, CF','cf','5'],
  ['art 5, X, da CF','cf','5'],
  ['ADCT art. 1','cf','adct-1'],
  ['CF ADCT 1','cf','adct-1'],
  ['Art. 1 CF','cf','1'],
  ['SV13','sv','13'],
  ['sv 13','sv','13'],
  ['Súmula Vinculante nº 13 STF','sv','13'],
  ['súmula 331 do tst','tst','331'],
  ['Art. 55 CTN','ctn','52']
 ];
 for(const [query,id,article] of cases){
  const result=searchLibraryReferences(query);
  assert.equal(result.length,1,query);
  assert.equal(result[0].code.id,id,query);
  assert.equal(result[0].article.id,article,query);
 }
});
test('sumula sem tribunal busca em SV, STF, STJ e TST; leitor mantém só a coleção aberta',()=>{
 const r331=searchLibraryReferences('sumula 331');
 assert.ok(r331.length>=2,'esperado encontrar Súmula 331 em múltiplos tribunais');
 assert.ok(r331.every(r=>['sv','stf','stj','tst'].includes(r.code.id)));
 assert.ok(r331.some(r=>r.code.id==='tst'&&r.article.id==='331'));
 assert.ok(r331.some(r=>r.code.id==='stj'&&r.article.id==='331'));
 assert.ok(r331.some(r=>r.code.id==='stf'&&r.article.id==='331'));
 const r13=searchLibraryReferences('Súmula 13');
 assert.deepEqual(r13.map(r=>r.code.id).sort(),['stf','stj','sv','tst']);
 // No leitor, continua valendo apenas a coleção aberta
 const cf=collections.find(c=>c.id==='cf');
 const tst=collections.find(c=>c.id==='tst');
 assert.deepEqual(searchArticles(cf,'sumula 331'),[]);
 assert.deepEqual(searchArticles(tst,'sumula 331').map(a=>a.id),['331']);
});
test('distinção estrita entre súmula comum, súmula vinculante e OJ',()=>{
 const sv13=searchLibraryReferences('Súmula Vinculante 13');
 assert.deepEqual(sv13.map(r=>[r.code.id,r.article.id]),[['sv','13']]);
 assert.equal(parseReference('Súmula Vinculante 13 STJ'),null);
 assert.equal(searchLibraryReferences('Súmula Vinculante 13 STJ'),null);
 assert.equal(parseReference('Súmula 13 SBDI-1'),null);
 assert.equal(searchLibraryReferences('Súmula 13 SBDI-1'),null);
 const oj13=searchLibraryReferences('OJ 13 SBDI-1');
 assert.deepEqual(oj13.map(r=>[r.code.id,r.article.id]),[['oj-sdi1','13']]);
});
test('searchLibraryReferences respeita pool parcial quando informado',()=>{
 const tstOnly=collections.filter(c=>c.id==='tst');
 const partial=searchLibraryReferences('sumula 331',tstOnly);
 assert.deepEqual(partial.map(r=>[r.code.id,r.article.id]),[['tst','331']]);
});
test('busca de coleções reconhece número da lei com ou sem ponto e ano',()=>{
 for(const query of ['lei 11.340','lei 11340']){
  const found=searchLibraryCollections(query);
  assert.ok(found.some(c=>c.id==='maria-penha'),query);
 }
 const cdc=searchLibraryCollections('lei 8.078/1990');
 assert.ok(cdc.some(c=>c.id==='cdc'));
});
test('texto comum continua sendo texto e referência inexistente não vira outro artigo',()=>{
 for(const query of ['consumidor','CPC','ação ou omissão','Art. 60 XYZ','CF 60 CC','5 x','lei 11.340','lei 8.078/1990'])assert.equal(parseReference(query),null,query);
 assert.deepEqual(searchLibraryReferences('Art. 99999 CF'),[]);
 const results=searchLibraryReferences('Art. 60');
 assert.ok(results.length>1);
 assert.ok(results.every(result=>result.code.id!=='sv'&&(result.article.number==='60'||Number(result.article.number)<=60&&result.article.rangeEnd>=60)));
});
