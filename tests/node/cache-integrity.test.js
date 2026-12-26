import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {createHash,webcrypto} from 'node:crypto';
import test from 'node:test';
const source=path=>readFileSync(new URL(path,import.meta.url),'utf8');
const valid='{"text":"verified"}',bad='{"text":"incorrect"}';
const sha256=createHash('sha256').update(valid).digest('hex');
const spec={file:'data/collection.'+sha256+'.json',sha256};
const scope='https://lexa.test/',url=scope+spec.file;
function harness(sw,{current,previous,online}){
 const data=new Map();let fetches=0;
 const cacheName='lexa-offline:'+encodeURIComponent(scope)+':test';
 const oldName='lexa-offline:'+encodeURIComponent(scope)+':old';
 const mapFor=name=>{if(!data.has(name))data.set(name,new Map());return data.get(name)};
 if(current!==undefined)mapFor(cacheName).set(url,new Response(current));
 if(previous!==undefined)mapFor(oldName).set(url,new Response(previous));
 const caches={keys:async()=>[...data.keys()],open:async name=>({match:async key=>mapFor(name).get(key)?.clone(),put:async(key,response)=>{mapFor(name).set(key,response.clone());},delete:async key=>mapFor(name).delete(key)}),delete:async name=>data.delete(name)};
 const self={registration:{scope},addEventListener(){}};
 const context=vm.createContext({URL,Request,Response,crypto:webcrypto,caches,self,console,fetch:async()=>{fetches++;if(!online)throw Error('offline');return new Response(valid)}});
 vm.runInContext(sw.replace('__LEXA_VERSION__','test').replace('__LEXA_INTEGRITY_MANIFEST__',JSON.stringify([spec])).replace('__LEXA_COLLECTION_FILES__','[]'),context);
 return {ensure:()=>vm.runInContext('ensureFile',context)(spec,[oldName]),fetches:()=>fetches,cache:()=>mapFor(cacheName).get(url)?.clone()};
}
const sw=source('../../src/sw.js');
for(const location of ['current','previous']){
 test('corrupted '+location+' cache is not returned and repaired online',async()=>{
  const h=harness(sw,{[location]:bad,online:true});
  assert.equal(await (await h.ensure()).text(),valid);
  assert.equal(h.fetches(),1);
  assert.equal(await h.cache().text(),valid);
 });
 test('corrupted '+location+' cache is rejected offline',async()=>{
  const h=harness(sw,{[location]:bad,online:false});
  await assert.rejects(h.ensure());
 });
 test('valid '+location+' cache still works offline',async()=>{
  const h=harness(sw,{[location]:valid,online:false});
  assert.equal(await (await h.ensure()).text(),valid);
  assert.equal(h.fetches(),0);
 });
}
