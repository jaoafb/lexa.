import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdtemp,cp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {collections} from '../../src/data.js';

async function renderHome(payload,interact){
 const html=await readFile(new URL('../../dist/index.html',import.meta.url),'utf8');
 const entry=html.match(/<script type="module" src="\.\/([^\"]+)"/)[1];
 const folder=await mkdtemp(join(tmpdir(),'lexa-native-modules-'));
 await writeFile(join(folder,'package.json'),'{"type":"module"}');
 await cp(new URL('../../dist/'+dirname(entry)+'/',import.meta.url),join(folder,'app'),{recursive:true});
 if(payload){
  const path=join(folder,'app/collections.js'),original=await readFile(path,'utf8');
  const injected=original.replace('"name":"Constituição Federal"','"name":'+JSON.stringify(payload));
  assert.notEqual(original,injected);await writeFile(path,injected);
 }
 const nodes=new Map();
 const node=selector=>{if(!nodes.has(selector))nodes.set(selector,{innerHTML:'',value:'',hidden:selector==='#settings-page',dataset:{},classList:{toggle(){},remove(){}},addEventListener(){},setAttribute(){},removeAttribute(){},focus(){},querySelector:node});return nodes.get(selector);};
 const tabs=['shortcuts','areas','index','sumulas'].map(id=>Object.assign(node(id),{dataset:{homeTab:id}}));
 const previous={document:globalThis.document,window:globalThis.window,location:globalThis.location};
 globalThis.document={body:{classList:{toggle(){},remove(){}}},querySelector:node,querySelectorAll:selector=>selector==='[data-home-tab]'?tabs:[],documentElement:{classList:{toggle(){},remove(){}}},addEventListener(){}};
 globalThis.window={addEventListener(){},scrollTo(){}};globalThis.location={hash:''};
 try{await import(pathToFileURL(join(folder,'app/app.js')).href);interact?.(nodes);return {html,nodes};}
 finally{Object.assign(globalThis,previous);await rm(folder,{recursive:true,force:true});}
}
const homeLinks=html=>[...html.matchAll(/class="code-card home-entry" href="([^"]+)"/g)].map(match=>match[1]);
test('shell e módulos nativos inicializam atalhos sem carregar textos jurídicos',async()=>{
 const {html,nodes}=await renderHome();
 assert.ok(Buffer.byteLength(html)<300_000);
 assert.doesNotMatch(html,/A Constituição poderá ser emendada/);
 assert.match(html,/<style>/);assert.match(html,/rel="modulepreload"/);
 assert.deepEqual(homeLinks(nodes.get('#cards').innerHTML),['cf','civil','cpc','penal','cpp','clt','cdc','ctn'].map(id=>'#/'+id));
 assert.match(nodes.get('#cards').innerHTML,/href="#\/emendas"/);
 const totalSumulas=collections.filter(c=>c.kind==='sumulas').length;
 assert.ok(nodes.get('#app').innerHTML.includes(`${totalSumulas}</strong><span>coleções de súmulas e OJs`));
});
test('áreas e índice percorrem o catálogo inteiro sem duplicatas ou listas extensas',async()=>{
 await renderHome(undefined,nodes=>{
  const cards=nodes.get('#cards');
  const click=dataset=>cards.onclick({target:{closest:()=>({dataset})}});
  const capture=keys=>{
   const links=homeLinks(cards.innerHTML);
   assert.ok(links.length>0&&links.length<=12);
   keys.push(...links);
   while(/data-page="1"\s*>/.test(cards.innerHTML)){
    click({page:'1'});keys.push(...homeLinks(cards.innerHTML));
   }
  };
  const all=collections.map(c=>'#/'+encodeURIComponent(c.id)).sort();
  nodes.get('sumulas').onclick();
  assert.deepEqual(homeLinks(cards.innerHTML),collections.filter(c=>c.kind==='sumulas').map(c=>'#/'+c.id));
  nodes.get('areas').onclick();
  const areas=[...cards.innerHTML.matchAll(/<option value="([^"]+)"/g)].map(match=>match[1]);
  const byArea=[];
  for(const value of areas){cards.onchange({target:{id:'home-area',value}});capture(byArea);}
  assert.deepEqual(byArea.sort(),collections.filter(c=>c.kind!=='sumulas').map(c=>'#/'+encodeURIComponent(c.id)).sort());
  nodes.get('index').onclick();
  const letters=[...cards.innerHTML.matchAll(/data-letter="([^"]+)"/g)].map(match=>match[1]);
  const byInitial=[];
  for(const letter of letters){click({letter});capture(byInitial);}
  assert.deepEqual(byInitial.sort(),all);
  nodes.get('shortcuts').onclick();
  assert.equal(homeLinks(cards.innerHTML).length,8);
 });
});
test('campos do catálogo continuam sendo texto escapado em módulos nativos',async()=>{
 const payload='<img src=x onerror="globalThis.pwned=true">';
 const {nodes}=await renderHome(payload);
 assert.ok(nodes.get('#cards').innerHTML.includes('&lt;img src=x onerror=&quot;globalThis.pwned=true&quot;&gt;'));
 assert.ok(!nodes.get('#cards').innerHTML.includes(payload));assert.equal(globalThis.pwned,undefined);
});
