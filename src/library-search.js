import {collections,normalize,searchLibraryReferences} from './data.js';

import {createSearchIndex,searchArticle,fieldRuns} from './search-index.js';
const localIndexes=new WeakMap(),normalizedIndexes=new WeakMap(),normalizedRanges=new WeakMap();
function searchIndex(code){
 if(code.searchIndex)return code.searchIndex;
 if(!localIndexes.has(code))localIndexes.set(code,createSearchIndex(code));
 return localIndexes.get(code);
}
function normalizedIndex(index){
 if(!normalizedIndexes.has(index))normalizedIndexes.set(index,index.articles.map(entry=>entry.fields.map(field=>normalize(field[1]))));
 return normalizedIndexes.get(index);
}
function deletedRangesFor(field){
 if(!normalizedRanges.has(field)){
  normalizedRanges.set(field,field[2].map(([start,end])=>[normalize(field[1].slice(0,start)).length,normalize(field[1].slice(0,end)).length]));
 }
 return normalizedRanges.get(field);
}
export function searchLibraryTextWithMode(query,area='Todas as áreas',pool=collections){
 const q=normalize(query.trim());
 if(q.length<2||searchLibraryReferences(q)!==null)return {groups:[],allWords:false,terms:[]};
 const scoped=pool.filter(code=>area==='Todas as áreas'||code.area.includes(area));
 const exact=scoped.map(code=>{
  const matches=[];
  const index=searchIndex(code),normalized=normalizedIndex(index);
  for(let articleIndex=0;articleIndex<index.articles.length;articleIndex++){
   const entry=index.articles[articleIndex],match=selectLibraryMatch(entry.fields,q,normalized[articleIndex],true);
   if(match)matches.push({article:searchArticle(entry,index),match});
  }
  return {code,matches};
 }).filter(group=>group.matches.length);
 if(exact.length)return {groups:exact,allWords:false,terms:[]};
 const terms=[...new Set(q.split(/\s+/).filter(Boolean))];
 if(terms.length<2)return {groups:[],allWords:false,terms:[]};
 const fallback=scoped.map(code=>{
  const matches=[];
  const index=searchIndex(code),normalized=normalizedIndex(index);
  for(let articleIndex=0;articleIndex<index.articles.length;articleIndex++){
   const entry=index.articles[articleIndex],match=selectLibraryAllWordsMatch(entry.fields,terms,normalized[articleIndex],true);
   if(match)matches.push({article:searchArticle(entry,index),match});
  }
  return {code,matches};
 }).filter(group=>group.matches.length);
 return {groups:fallback,allWords:fallback.length>0,terms:fallback.length?terms:[]};
}

export function searchLibraryText(query,area='Todas as áreas'){
 return searchLibraryTextWithMode(query,area).groups;
}

const matchRank=match=>{
 if(match.deleted||match.hasDeletedOnlyTerm)return 2;
 if(match.kind==='notes'||match.hasNotesOnlyTerm)return 2;
 if(match.kind==='title')return 0;
 if(match.kind==='text')return 1;
 return 2;
};

export function sortLibraryGroups(groups){
 return groups
  .map((group,index)=>({group,index,rank:Math.min(...group.matches.map(item=>matchRank(item.match)))}))
  .sort((a,b)=>a.rank-b.rank||a.index-b.index)
  .map(item=>item.group);
}

const originRank={title:0,text:1,notes:2,deleted:3};

// Fallback when an exact phrase has no hit: requires every normalized term to appear
// somewhere in the entry, records each term's strongest source origin, and selects
// the best excerpt without presenting struck-only or notes-only terms as body hits.
export function selectLibraryAllWordsMatch(fields,terms,texts=fields.map(field=>normalize(field[1])),normalizedTerms=false){
 const list=(normalizedTerms?terms:terms.map(t=>normalize(t.trim()))).filter(Boolean);
 if(!list.length)return null;
 if(!list.every(term=>texts.some(text=>text.includes(term))))return null;
 const findTermPosition=(field,text,term)=>{
  const hit=text.indexOf(term);
  if(hit<0)return null;
  if(!field[2]?.length)return {index:hit,deleted:false};
  const ranges=deletedRangesFor(field);
  for(let pos=hit;pos>=0;pos=text.indexOf(term,pos+1)){
   if(!ranges.some(([start,end])=>pos<end&&pos+term.length>start))return {index:pos,deleted:false};
  }
  return {index:hit,deleted:true};
 };
 const termOrigins=list.map(term=>{
  let bestOrigin='deleted';
  for(let n=0;n<fields.length;n++){
   const found=findTermPosition(fields[n],texts[n],term);
   if(!found)continue;
   const origin=found.deleted?'deleted':fields[n][0]==='title'?'title':fields[n][0]==='text'?'text':'notes';
   if(originRank[origin]<originRank[bestOrigin])bestOrigin=origin;
   if(bestOrigin==='title')break;
  }
  return {term,origin:bestOrigin};
 });
 const hasDeletedOnlyTerm=termOrigins.some(item=>item.origin==='deleted');
 const hasNotesOnlyTerm=termOrigins.some(item=>item.origin==='notes');
 let best=null,bestScore=null;
 for(let n=0;n<fields.length;n++){
  const field=fields[n],text=texts[n];
  let hitCount=0,nonDeletedCount=0,firstNonDeleted=null,firstAny=null;
  for(const term of list){
   const found=findTermPosition(field,text,term);
   if(!found)continue;
   hitCount++;
   if(!firstAny)firstAny={term,...found};
   if(!found.deleted){
    nonDeletedCount++;
    if(!firstNonDeleted)firstNonDeleted={term,...found};
   }
  }
  if(!hitCount)continue;
  const chosen=firstNonDeleted||firstAny;
  const fieldOrigin=chosen.deleted?'deleted':field[0]==='title'?'title':field[0]==='text'?'text':'notes';
  const score=[originRank[fieldOrigin],-nonDeletedCount,-hitCount,n];
  const better=!bestScore||score.some((value,i)=>value!==bestScore[i]&&score.slice(0,i).every((v,j)=>v===bestScore[j])&&value<bestScore[i]);
  if(better){
   bestScore=score;
   best={kind:field[0],runs:fieldRuns(field),text:field[1],index:chosen.index,query:chosen.term,deleted:chosen.deleted,terms:list,termOrigins,hasDeletedOnlyTerm,hasNotesOnlyTerm};
  }
 }
 return best;
}

// Prefer a hit whose characters are not struck in the source. This does not
// certify legal force; historical-only matches remain in their original order.
export function selectLibraryMatch(fields,query,texts=fields.map(field=>normalize(field[1])),normalizedQuery=false){
 const q=normalizedQuery?query:normalize(query.trim());if(!q)return null;
 const present=(field,index,deleted)=>({kind:field[0],runs:fieldRuns(field),text:field[1],index,query:q,deleted});
 let historical=null;
 for(let n=0;n<fields.length;n++){
  const field=fields[n],text=texts[n];let hit=text.indexOf(q);
  if(hit<0)continue;
  if(!field[2]?.length)return present(field,hit,false);
  // Source offsets are UTF-16; normalization can remove accents/combining marks.
  const ranges=deletedRangesFor(field);
  if(!historical)historical={field,index:hit};
  for(;hit>=0;hit=text.indexOf(q,hit+1)){
   if(!ranges.some(([start,end])=>hit<end&&hit+q.length>start))return present(field,hit,false);
  }
 }
 return historical?present(historical.field,historical.index,true):null;
}

export function libraryExcerpt(match,limit=220){
 // Map normalized positions back to the original characters; do not alter accents
 // or remove the deletion marks that distinguish historical source text.
 const targetEnd=match.index+match.query.length;
 const positions=[];let offset=0;
 for(const char of match.text){
  const code=char.charCodeAt(0);
  const len=code<128?1:normalize(char).length;
  for(let index=0;index<len;index++)positions.push({start:offset,end:offset+char.length});
  offset+=char.length;
  if(positions.length>=targetEnd)break;
 }
 const hit=positions[match.index]?.start||0;
 const hitEnd=positions[targetEnd-1]?.end||hit;
 const start=Math.max(0,hit-65),end=Math.min(match.text.length,Math.max(start+limit,hitEnd));
 let cursor=0;const runs=[];
 for(const run of match.runs){
  const from=Math.max(0,start-cursor),to=Math.min(run.text.length,end-cursor);
  if(to>from)runs.push({...run,text:run.text.slice(from,to)});
  cursor+=run.text.length;
 }
 return {runs,leading:start>0,trailing:end<match.text.length};
}
