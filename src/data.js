import {articleLookup} from './article-lookup.js';
import {searchArticle} from './search-index.js';
import {catalog} from './catalog.js';
import {collections,codes} from './collections.js';
import {normalize} from './collection-model.js';
export {collections,codes,normalize};

export function articleLabel(article) {
 if(article.kind==='vinculante')return `Súmula Vinculante ${article.number}`;
 if(article.kind==='sumula')return `Súmula ${article.number}`;
 if(article.kind==='oj')return `OJ ${article.number}`;
 const format = n => String(n).replace(/^(\d+)(.*)$/,(_,base,suffix)=>Number(base).toLocaleString('pt-BR')+suffix);
 return `${article.scope==='adct'?'ADCT · ':''}${article.rangeEnd?'Arts.':'Art.'} ${format(article.number)}${article.rangeEnd?' a '+format(article.rangeEnd):''}`;
}
export function articleById(code, id) {
 const pool=code.loaded?code.articles:(code.searchIndex?.articles||code.articles);
 const present=entry=>code.searchIndex&&!code.loaded?entry&&searchArticle(entry,code.searchIndex):entry;
 const lookup=articleLookup(pool);
 const exact = lookup.ids.get(id);
 if(exact) return present(exact);
 const scope = id.startsWith('adct-') ? 'adct' : 'main';
 const n = Number(id.replace('adct-',''));
 return present(lookup.ranges.find(article=>article.scope===scope && article.rangeEnd && n>=Number(article.number) && n<=article.rangeEnd));
}
const referenceAliases = [
 ...catalog.flatMap(code=>[code.short,code.name].map(alias=>({alias:normalize(alias),codeId:code.id}))),
 ...[['Lei de Licitações','licitacoes'],['licitações','licitacoes'],['Maria da Penha','maria-penha'],['Improbidade','improbidade']].map(([alias,codeId])=>({alias:normalize(alias),codeId})),
 {alias:'cf/88',codeId:'cf'}, {alias:'cf88',codeId:'cf'}, {alias:'constituição',codeId:'cf'},
 {alias:'penal',codeId:'penal'},
 {alias:'adct',codeId:'cf',scope:'adct'},
 ...['súmula vinculante','sv'].map(alias=>({alias:normalize(alias),codeId:'sv'})),
 ...['súmula stj','súmulas do stj','stj'].map(alias=>({alias:normalize(alias),codeId:'stj'})),
 ...['súmula stf','súmulas do stf','stf'].map(alias=>({alias:normalize(alias),codeId:'stf'})),
 ...['súmula tst','súmulas do tst','tst'].map(alias=>({alias:normalize(alias),codeId:'tst'})),
 ...['oj-sdi1t','oj sdi-1t','oj sdi1t','sdi-1t','sdi1t'].map(alias=>({alias:normalize(alias),codeId:'oj-sdi1t'})),
 ...['oj-sdi1','oj sdi-1','oj sdi1','sdi-1','sdi1','sbdi-1','sbdi1'].map(alias=>({alias:normalize(alias),codeId:'oj-sdi1'})),
 ...['oj-sdi2','oj sdi-2','oj sdi2','sdi-2','sdi2','sbdi-2','sbdi2'].map(alias=>({alias:normalize(alias),codeId:'oj-sdi2'})),
 ...['oj-sdc','oj sdc','sdc'].map(alias=>({alias:normalize(alias),codeId:'oj-sdc'}))
].map(item=>({...item,alias:normalize(item.alias)})).sort((a,b)=>b.alias.length-a.alias.length);

const SUMULA_ONLY_IDS = new Set(['sv','stj','stf','tst']);
const ROMAN_NUMERAL = /^(?:m{0,3}(?:cm|cd|d?c{0,3})(?:xc|xl|l?x{0,3})(?:ix|iv|v?i{0,3}))$/;
const lawKey = value => normalize(value).replace(/\b(?:n[º°o.]*|numero)\s*/g,'').replace(/(\d)\.(\d{3})(?!\d)/g,'$1$2').replace(/\s+/g,' ').trim();
const articleFieldTextsCache = new WeakMap();

export function articleFieldTexts(article) {
 if (!articleFieldTextsCache.has(article)) {
  const fields = [
   ...(article.paragraphs || []).map(p => normalize((p.runs || []).map(r => r.text).join(''))),
   ...(article.title ? [normalize(article.title)] : []),
   ...(article.notes || []).map(p => normalize((p.runs || []).map(r => r.text).join('')))
  ];
  articleFieldTextsCache.set(article, fields);
 }
 return articleFieldTextsCache.get(article);
}

export function searchLibraryCollections(query, pool = collections) {
 const q = normalize(query.trim());
 if (!q) return [];
 const qLaw = lawKey(query);
 return pool.filter(c => {
  const text = normalize([c.name, c.short, c.area, c.description, c.law || ''].join(' '));
  if (text.includes(q)) return true;
  if (!c.law || !qLaw) return false;
  return lawKey(c.law).includes(qLaw);
 });
}

export function parseReference(query) {
 let rest=normalize(query).trim().replace(/[,;]+/g,' ').replace(/\s+/g,' ').replace(/[–—]/g,'-').replace(/^(sv|adct)(?=\d)/,'$1 ');
 if(/^(?:sv|sumula\s+vinculante)\b/.test(rest))rest=rest.replace(/\s+(?:do )?stf$/,'');
 let codeId=null,scope=null;
 for(let pass=0;pass<3;pass++){
  let matched=false;
  for(const item of referenceAliases){
   let next;
   if(rest.startsWith(item.alias+' '))next=rest.slice(item.alias.length).trim();
   else if(rest.endsWith(' '+item.alias))next=rest.slice(0,-item.alias.length).trim().replace(/\s+(?:da|do|de)$/,'');
   else continue;
   if(codeId&&codeId!==item.codeId)return null;
   codeId=item.codeId;scope=item.scope||scope;rest=next;matched=true;break;
  }
  if(!matched)break;
 }
 const isArticle=/^(?:arts?\.?|artigos?)\s*/.test(rest);
 const isSumula=/^sumulas?\b/.test(rest);
 const isOj=/^ojs?\b/.test(rest);
 const isSumulaFamily=SUMULA_ONLY_IDS.has(codeId)||Boolean(codeId?.startsWith('oj-'));
 rest=rest.replace(/^(?:artigos?|arts?\.?|sumulas?|ojs?)\s*/,'').replace(/^n[.º°o]*\s*/,'');
 const match=rest.match(/^(\d+(?:\.\d{3})*)(?:[º°])?((?:\s*-\s*[a-z]+)*)(?:\s+(?:(inciso|inc\.?)\s+)?([a-z]+))?\.?$/);
 if(!match)return null;
 const inciso=match[4]||'';
 if(inciso&&(!ROMAN_NUMERAL.test(inciso)||!(isArticle||codeId)||isSumula||isOj||isSumulaFamily))return null;
 if(isArticle&&isSumulaFamily)return null;
 if(isSumula&&codeId&&!SUMULA_ONLY_IDS.has(codeId))return null;
 if(isOj&&codeId&&!codeId.startsWith('oj-'))return null;
 const kind=codeId==='sv'?'vinculante':(SUMULA_ONLY_IDS.has(codeId)||isSumula)?'sumula':(codeId?.startsWith('oj-')||isOj)?'oj':isArticle?'article':null;
 return {codeId,scope:scope||(codeId?'main':null),number:match[1].replace(/\./g,'')+match[2].replace(/\s/g,'').toUpperCase(),kind};
}

export function searchLibraryReferences(query, pool = collections) {
 const ref=parseReference(query);
 if(!ref)return null;
 return pool.filter(code=>{
  if(ref.codeId)return code.id===ref.codeId;
  if(ref.kind==='article')return code.kind!=='sumulas';
  if(ref.kind==='sumula')return SUMULA_ONLY_IDS.has(code.id);
  if(ref.kind==='oj')return code.id.startsWith('oj-');
  return true;
 }).flatMap(code=>{
  const article=articleById(code,(ref.scope==='adct'?'adct-':'')+ref.number);
  return article?[{code,article}]:[];
 });
}

export function searchArticlesWithMode(code, query, scope = 'main') {
 const q=normalize(query.trim());
 const ref=parseReference(q);
 const lookup=articleLookup(code.articles);
 let pool=scope==='all'?code.articles:(lookup.scopes.get(scope)||[]);
 if(!q)return {articles:pool,allWords:false,terms:[]};
 if(ref){
  if(ref.codeId&&ref.codeId!==code.id)return {articles:[],allWords:false,terms:[]};
  if(ref.kind==='article'&&code.kind==='sumulas')return {articles:[],allWords:false,terms:[]};
  if(ref.kind==='sumula'&&!SUMULA_ONLY_IDS.has(code.id))return {articles:[],allWords:false,terms:[]};
  if(ref.kind==='oj'&&!code.id.startsWith('oj-'))return {articles:[],allWords:false,terms:[]};
  if(ref.scope)pool=lookup.scopes.get(ref.scope)||[];
  const matched=pool.filter(article=>article.number===ref.number||(!ref.number.includes('-')&&article.rangeEnd&&Number(ref.number)>=Number(article.number)&&Number(ref.number)<=article.rangeEnd));
  return {articles:matched,allWords:false,terms:[]};
 }
 const exact=pool.filter(article=>articleFieldTexts(article).some(text=>text.includes(q)));
 if(exact.length)return {articles:exact,allWords:false,terms:[]};
 const terms=[...new Set(q.split(/\s+/).filter(Boolean))];
 if(terms.length<2)return {articles:[],allWords:false,terms:[]};
 const fallback=pool.filter(article=>{
  const texts=articleFieldTexts(article);
  return terms.every(term=>texts.some(text=>text.includes(term)));
 });
 return {articles:fallback,allWords:fallback.length>0,terms:fallback.length?terms:[]};
}

export function searchArticles(code, query, scope = 'main') {
 return searchArticlesWithMode(code, query, scope).articles;
}
