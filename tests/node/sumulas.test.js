import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {collections,codes,normalize,articleLabel,searchArticles,articleById} from '../../src/data.js';
import {sumulas} from '../../data/archive/sumulas.js';
import {tribunalSumulas} from '../../data/official/tribunal-sumulas.js';
import {collectionDate,articleStatusLabel} from '../../src/presentation.js';
import {createSearchIndex,searchArticle} from '../../src/search-index.js';
import {articleCopyText} from '../../src/copy.js';
const sv={...sumulas[0],articles:sumulas[0].articles.map(a=>({...a,text:a.paragraphs.map(p=>p.runs.map(r=>r.text).join('')).join('\n'),searchText:normalize([...a.paragraphs,...a.notes].map(p=>p.runs.map(r=>r.text).join('')).join('\n'))}))};

test('PDF novo preservado, 63 identidades próprias, sem misturar com as legislações',()=>{
 const sources=JSON.parse(readFileSync(new URL('../../monitor/sources.json',import.meta.url),'utf8'));
 assert.equal(codes.length,sources.length);
 assert.equal(collections.length,sources.length+1+tribunalSumulas.length);
 assert.equal(sv.articles.length,63);
 assert.deepEqual(sv.articles.map(a=>a.id),Array.from({length:63},(_,i)=>String(i+1)));
 const manifest=JSON.parse(readFileSync(new URL('../../sources/sumulas-manifest.json',import.meta.url)));
 assert.equal(createHash('sha256').update(readFileSync(new URL('../../'+manifest.pdf,import.meta.url))).digest('hex'),manifest.sha256);
 assert.equal(manifest.declaredConsultationDate,'2026-10-16');
 for(const a of sv.articles){
  assert.equal(articleLabel(a),'Súmula Vinculante '+a.number);
  assert.ok(a.page>=1&&a.endPage>=a.page&&a.endPage<=236);
  assert.ok(sv.sections.some(s=>s.id===a.sectionId));
  assert.equal(new URL(a.url).hostname,'portal.stf.jus.br');
  for(const p of [...a.paragraphs,...a.notes])assert.ok(p.page>=a.page&&p.page<=a.endPage);
 }
});
test('busca por número, nome, sigla e texto do enunciado ou dos precedentes',()=>{
 for(const q of ['13','SV 13','sv13','Súmula 13','Súmula Vinculante nº 13'])assert.deepEqual(searchArticles(sv,q).map(a=>a.id),['13']);
 assert.equal(searchArticles(sv,'SV 999').length,0);
 assert.ok(searchArticles(sv,'cônjuge').some(a=>a.id==='13'));
 assert.ok(searchArticles(sv,'Rcl 87.875').some(a=>a.id==='63'));
 assert.match(articleById(sv,'63').text,/não configura crime hediondo/);
 assert.match(articleById(codes.find(c=>c.id==='civil'),'13').text,/Salvo por exigência médica/);
});
test('situações do documento preservadas sem confundir precedentes com enunciado',()=>{
 assert.equal(articleById(sv,'9').status,'cancelled');
 assert.equal(articleById(sv,'30').status,'pending');
 assert.equal(articleById(sv,'30').text,'A Súmula Vinculante 30 está pendente de publicação.');
 assert.equal(articleById(sv,'13').status,'as_provided');
 assert.doesNotMatch(articleById(sv,'13').text,/Precedente|Jurisprudência selecionada|RE 579/);
 assert.ok(articleById(sv,'13').notes.some(p=>p.heading&&p.runs[0].text==='Precedentes Representativos'));
 assert.ok(articleById(sv,'63').notes.some(p=>p.runs[0].text.includes('Rcl 87.875')));
});

 test('coleção ativa das súmulas mantém cobertura e procedência válidas',()=>{
 const active=collections.find(c=>c.id==='sv');
 assert.ok(active.articles.length>=63);
 for(let n=1;n<=active.articles.length;n++)assert.ok(articleById(active,String(n)));
 if(active.source.kind==='official_stf'){
  const snapshot=JSON.parse(readFileSync(new URL('../../'+active.source.snapshot,import.meta.url)));
  assert.equal(snapshot.semantic_sha256,active.source.sha256);
  assert.equal(snapshot.captured_at,active.source.capturedAt);
  for(const article of active.articles){
   const item=JSON.parse(readFileSync(new URL('../../monitor/stf/items/'+article.number+'.json',import.meta.url)));
   assert.deepEqual(item.article.paragraphs,article.paragraphs);
   assert.equal(item.source_url,article.url);
  }
 }else assert.equal(active.source.kind,'supplied_pdf');
 });

test('súmulas do STJ, STF, TST e OJs do TST integram o acervo com ramos, cancelamentos e busca',()=>{
 const stj=collections.find(c=>c.id==='stj');
 const stf=collections.find(c=>c.id==='stf');
 const tst=collections.find(c=>c.id==='tst');
 const sdi1=collections.find(c=>c.id==='oj-sdi1');
 assert.equal(stj.articles.length,676);
 assert.equal(stf.articles.length,736);
 assert.equal(tst.articles.length,463);
 assert.equal(sdi1.articles.length,421);
 assert.equal(articleById(stj,'61').status,'cancelled');
 assert.equal(articleById(stf,'619').status,'cancelled');
 assert.equal(articleLabel(articleById(stj,'385')),'Súmula 385');
 assert.equal(articleLabel(articleById(sdi1,'394')),'OJ 394');
 assert.deepEqual(searchArticles(stj,'Súmula 385 STJ').map(a=>a.id),['385']);
 assert.deepEqual(searchArticles(tst,'Súmula 331 TST').map(a=>a.id),['331']);
 assert.deepEqual(searchArticles(sdi1,'OJ 394 SDI-1').map(a=>a.id),['394']);
});


test('fontes recapturadas: status próprios, lacunas e proveniência documental',()=>{
 const byId=Object.fromEntries(tribunalSumulas.map(c=>[c.id,c]));
 const get=(id,n)=>byId[id].articles.find(a=>a.number===String(n));
 assert.equal(get('stj',222).status,'cancelled');
 assert.equal(get('stj',293).status,'as_provided');
 assert.equal(get('stj',357).statusLabel,'Revogada');
 assert.equal(get('stf',3).statusLabel,'Superada');
 assert.equal(get('tst',228).number,'228');
 assert.equal(get('tst',311).number,'311');
 for(const [id,count] of Object.entries({stf:736,stj:676,tst:463,'oj-sdi1':421,'oj-sdi1t':79,'oj-sdi2':158,'oj-sdc':38})){
  const col=byId[id];
  assert.equal(col.articles.length,count);
  assert.deepEqual(col.articles.map(a=>Number(a.number)).sort((a,b)=>a-b),Array.from({length:count},(_,i)=>i+1));
  assert.equal(col.source.capturedAt,'2026-12-26');
  assert.equal(col.source.archiveManifest,'sources/tribunais/2026-12-26/manifest.json');
  for(const article of col.articles.filter(a=>!a.paragraphs.length)){
   assert.equal(article.status,'cancelled');
   assert.ok(article.notes.some(n=>n.runs.some(r=>r.text.includes('não apresenta enunciado separado'))));
  }
 }
});


test('data local, status documental e cópia são consistentes em todas as representações',()=>{
 const stj=tribunalSumulas.find(c=>c.id==='stj');
 const stf=tribunalSumulas.find(c=>c.id==='stf');
 assert.equal(collectionDate(stj.source),'26/12/2026');
 for(const [code,num,label] of [[stj,'357','Revogada'],[stf,'3','Superada']]){
  const article=code.articles.find(a=>a.number===num);
  assert.equal(articleStatusLabel(article),label);
  const index=createSearchIndex(code);
  assert.equal(articleStatusLabel(searchArticle(index.articles.find(a=>a.number===num),index)),label);
  assert.match(articleCopyText(code,article,'https://example.invalid'),new RegExp('Situação indicada na edição: '+label));
 }
});
