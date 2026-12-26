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
export function searchLibraryTextWithMode(query,area='Todas as áreas'){
 const q=normalize(query.trim());
 if(q.length<2||searchLibraryReferences(q)!==null)return {groups:[],allWords:false,terms:[]};
 const scoped=collections.filter(code=>area==='Todas as áreas'||code.area.includes(area));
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
 if(match.deleted)return 2;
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

// Fallback when an exact phrase has no hit: requires every normalized term to appear
// somewhere in the entry, then selects the highest-priority non-struck field match.
export function selectLibraryAllWordsMatch(fields,terms,texts=fields.map(field=>normalize(field[1])),normalizedTerms=false){
 const list=(normalizedTerms?terms:terms.map(t=>normalize(t.trim()))).filter(Boolean);
 if(!list.length)return null;
 if(!list.every(term=>texts.some(text=>text.includes(term))))return null;
 const ordered=fields.map((field,n)=>({field,text:texts[n],order:n,prio:field[0]==='title'?0:field[0]==='text'?1:2})).sort((a,b)=>a.prio-b.prio||a.order-b.order);
 let best=null,bestRank=Infinity;
 for(const {field,text} of ordered){
  const hasRanges=Boolean(field[2]?.length);
  const ranges=hasRanges?deletedRangesFor(field):null;
  for(const term of list){
   let hit=text.indexOf(term);
   if(hit<0)continue;
   if(!hasRanges){
    const candidate={kind:field[0],runs:fieldRuns(field),text:field[1],index:hit,query:term,deleted:false,terms:list};
    const rank=matchRank(candidate);
    if(rank<bestRank){best=candidate;bestRank=rank;}
    if(bestRank===0)return best;
    continue;
   }
   let nonDeleted=-1;
   for(let pos=hit;pos>=0;pos=text.indexOf(term,pos+1)){
    if(!ranges.some(([start,end])=>pos<end&&pos+term.length>start)){nonDeleted=pos;break;}
   }
   const candidate={kind:field[0],runs:fieldRuns(field),text:field[1],index:nonDeleted>=0?nonDeleted:hit,query:term,deleted:nonDeleted<0,terms:list};
   const rank=matchRank(candidate);
   if(rank<bestRank){best=candidate;bestRank=rank;}
   if(bestRank===0)return best;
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
