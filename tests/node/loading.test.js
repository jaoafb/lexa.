import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {loadSearchIndexes,loadSearchIndex} from '../../src/loading.js';

function makeCode(id){
 const payload=JSON.stringify({id,articles:[{id:'1',number:'1',scope:'main',section:0,fields:[['text','Art. 1º Teste.']]}],sections:['Geral']});
 const sha256=createHash('sha256').update(payload).digest('hex');
 return {code:{id,articleCount:1,search:{file:`data/search-${id}.${sha256}.json`,sha256}},payload};
}

function deferred(){
 let resolve,reject;
 const promise=new Promise((res,rej)=>{resolve=res;reject=rej;});
 return {promise,resolve,reject};
}

async function withMockBrowser(fetchImpl,fn){
 const prevFetch=globalThis.fetch;
 const prevDocument=globalThis.document;
 const prevWindow=globalThis.window;
 globalThis.fetch=fetchImpl;
 globalThis.document={baseURI:'https://lexa.test/'};
 globalThis.window={dispatchEvent(){}};
 try{await fn();}finally{
  globalThis.fetch=prevFetch;
  globalThis.document=prevDocument;
  globalThis.window=prevWindow;
 }
}

test('loadSearchIndexes contabiliza índice carregado simultaneamente por outra busca e preserva ordem original',async()=>{
 const a=makeCode('mock-conc-a'),b=makeCode('mock-conc-b'),c=makeCode('mock-conc-c');
 const gateA=deferred(),gateB=deferred(),gateC=deferred();
 const map=new Map([[a.code.search.file,{payload:a.payload,gate:gateA}],[b.code.search.file,{payload:b.payload,gate:gateB}],[c.code.search.file,{payload:c.payload,gate:gateC}]]);
 const progress=[];
 await withMockBrowser(async url=>{
  const file=new URL(url).pathname.slice(1);
  const entry=map.get(file);
  await entry.gate.promise;
  return new Response(entry.payload,{status:200});
 },async()=>{
  const taskMain=loadSearchIndexes([a.code,b.code,c.code],{allowPartial:true,onProgress:(done,total)=>progress.push([done,total])});
  const taskOther=loadSearchIndex(b.code);
  // C conclui antes de A; B conclui simultaneamente pela outra busca.
  gateB.resolve();
  await taskOther;
  gateC.resolve();
  await new Promise(r=>setTimeout(r,10));
  gateA.resolve();
  const result=await taskMain;
  assert.equal(result.aborted,false);
  assert.deepEqual(result.failed,[]);
  assert.deepEqual(result.loaded.map(item=>item.id),['mock-conc-a','mock-conc-b','mock-conc-c']);
  assert.deepEqual(progress.at(-1),[3,3]);
 });
});

test('loadSearchIndexes reconcilia falha parcial preservando ordem original das coleções',async()=>{
 const a=makeCode('mock-part-a'),b=makeCode('mock-part-b'),c=makeCode('mock-part-c');
 const gateA=deferred(),gateC=deferred();
 const progress=[];
 await withMockBrowser(async url=>{
  const file=new URL(url).pathname.slice(1);
  if(file===b.code.search.file)throw new TypeError('Failed to fetch');
  if(file===a.code.search.file){await gateA.promise;return new Response(a.payload,{status:200});}
  await gateC.promise;return new Response(c.payload,{status:200});
 },async()=>{
  const task=loadSearchIndexes([a.code,b.code,c.code],{allowPartial:true,onProgress:(done,total)=>progress.push([done,total])});
  gateC.resolve();
  await new Promise(r=>setTimeout(r,10));
  gateA.resolve();
  const result=await task;
  assert.equal(result.aborted,false);
  assert.deepEqual(result.loaded.map(item=>item.id),['mock-part-a','mock-part-c']);
  assert.deepEqual(result.failed.map(item=>item.id),['mock-part-b']);
  assert.ok(result.error instanceof Error);
  assert.deepEqual(progress.at(-1),[2,3]);
 });
});

test('loadSearchIndexes não dispara onProgress após busca ser abortada',async()=>{
 const a=makeCode('mock-abort-a');
 const progress=[];
 let calls=0;
 await withMockBrowser(async()=>{calls++;return new Response(a.payload,{status:200});},async()=>{
  const result=await loadSearchIndexes([a.code],{allowPartial:true,isActive:()=>false,onProgress:(done,total)=>progress.push([done,total])});
  assert.equal(result.aborted,true);
  assert.equal(calls,0);
  assert.deepEqual(progress,[]);
 });
});
