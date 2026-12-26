import {articleStatusLabel,escape,number,codeHref,highlight} from './presentation.js';
import {collections,normalize,articleById,articleLabel,parseReference,searchLibraryReferences,searchLibraryCollections} from './data.js';
import {initialCatalog} from './collections.js';
import {loadSearchIndexes,loadSearchIndex} from './loading.js';
import {loadFailureText} from './interface-copy.js';
import {searchLibraryTextWithMode,sortLibraryGroups,libraryExcerpt} from './library-search.js';

const libraryTabs={shortcuts:'Atalhos',areas:'Por área',index:'Índice A–Z',sumulas:'Súmulas e OJs'};
const quickIds=['cf','civil','cpc','penal','cpp','clt','cdc','ctn'];
const pageSize=12;
const allAreas='Todas as áreas';
const searchAreas=[allAreas,'Constitucional','Civil','Penal','Processual','Consumidor','Tributário','Trabalho','Infância e Juventude','Mulher','Administrativo','Súmulas'];
const examples=['Art. 5 CF','SV 13','dignidade'];
const exampleButton=query=>`<button type="button" data-example="${escape(query)}">${escape(query)}</button>`;
const icons={
 search:'<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4.5 4.5"/>',
 arrow:'<path d="M5 12h14m-6-6 6 6-6 6"/>'
};
const icon=name=>`<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${icons[name]}</svg>`;

export function createHomePage({app,lastReading,setCleanup}){
const laws=collections.filter(c=>c.kind!=='sumulas');
const sumulas=collections.filter(c=>c.kind==='sumulas');
const byName=(a,b)=>a.name.localeCompare(b.name,'pt-BR');
const areaNames=[...new Set(laws.map(c=>c.area))].sort((a,b)=>a.localeCompare(b,'pt-BR'));
const areaGroups=new Map(areaNames.map(area=>[area,laws.filter(c=>c.area===area).sort(byName)]));
const quickLaws=quickIds.map(id=>laws.find(code=>code.id===id)).filter(Boolean);
const initials=new Map();
for(const code of [...collections].sort((a,b)=>a.short.localeCompare(b.short,'pt-BR')||byName(a,b))){
 const letter=normalize(code.short).charAt(0).toUpperCase();
 if(!initials.has(letter))initials.set(letter,[]);
 initials.get(letter).push(code);
}
let mode='shortcuts',area='Direito Constitucional',letter=initials.keys().next().value,page=0,libraryQuery='',searchArea=allAreas;
function recentUpdatesSection(){
 // This build projection contains only incorporated textual changes, not baselines or processing events.
 const events=(initialCatalog?.recentUpdates||[]).filter(event=>event.totalChanges>0&&collections.some(code=>code.id===event.codeId));
 return events.length?'<a class="legislative-indicator" href="#/atualizacoes" aria-label="Consultar alterações legislativas registradas">Alterações<span class="indicator-full"> registradas</span> ↗</a>':'';
}

function collectionLinks(codes){
 return `<ul class="home-links">${codes.map(c=>`<li><a class="code-card home-entry" href="${codeHref(c)}"><span class="home-sigla">${escape(c.short)}</span><span class="home-entry-name">${escape(c.name)}</span>${icon('arrow')}</a>${c.id==='cf'&&initialCatalog?.amendments?'<a class="home-amendments" href="#/emendas" aria-label="Emendas Constitucionais">Emendas <span aria-hidden="true">↗</span></a>':''}</li>`).join('')}</ul>`;
}

function listing(codes,title){
 const start=page*pageSize,end=Math.min(start+pageSize,codes.length);
 return `<section class="home-listing" aria-label="${escape(title)}"><div class="home-panel-heading"><h3>${escape(title)}</h3><span role="status">${codes.length>pageSize?`${start+1}–${end} de `:''}${number(codes.length)} ${codes.length===1?'coleção':'coleções'}</span></div>${collectionLinks(codes.slice(start,end))}${codes.length>pageSize?`<div class="home-pages" role="group" aria-label="Páginas da lista"><button type="button" data-page="-1" ${page===0?'disabled':''}>← Anterior</button><button type="button" data-page="1" ${end===codes.length?'disabled':''}>Próxima →</button></div>`:''}</section>`;
}

function browse(){
 const cards=document.querySelector('#cards');
 cards.setAttribute('role','tabpanel');
 cards.setAttribute('aria-labelledby',`home-tab-${mode}`);
 document.querySelectorAll('[data-home-tab]').forEach(button=>{
  const selected=button.dataset.homeTab===mode;
  button.setAttribute('aria-selected',String(selected));
  button.tabIndex=selected?0:-1;
 });
 if(mode==='shortcuts'){
  cards.innerHTML=collectionLinks(quickLaws);
 }else if(mode==='sumulas'){
  cards.innerHTML=collectionLinks(sumulas);
 }else if(mode==='areas'){
  cards.innerHTML=`<div class="home-directory-control"><label for="home-area">Escolha uma área</label><select id="home-area">${areaNames.map(value=>`<option value="${escape(value)}"${value===area?' selected':''}>${escape(value)}</option>`).join('')}</select></div>${listing(areaGroups.get(area),area)}`;
 }else{
  cards.innerHTML=`<div class="home-alphabet" role="group" aria-label="Inicial da sigla">${[...initials.keys()].map(value=>`<button type="button" data-letter="${escape(value)}" aria-pressed="${value===letter}">${escape(value)}</button>`).join('')}</div>${listing(initials.get(letter),`Siglas com ${letter}`)}`;
 }
}

function searchCompanion(resume){
 if(resume)return `<section class="home-companion-card resume-reading" aria-labelledby="home-companion-title">
 <h2 id="home-companion-title">Continuar leitura</h2>
 <p id="home-resume-reference">${escape(resume.code.name)} <span>· ${articleLabel(resume.article)}</span></p>
 <a class="resume-link" href="${codeHref(resume.code,resume.article.id)}" aria-describedby="home-resume-reference">Retomar <span aria-hidden="true">→</span></a>
 <button id="forget-reading" type="button" aria-label="Remover esta consulta da página inicial">×</button></section>`;
 return `<section class="home-companion-card home-consult-guide" aria-labelledby="home-companion-title">
 <h2 id="home-companion-title">Como consultar</h2>
 <p>Referência exata: <span>${exampleButton(examples[0])} ou ${exampleButton(examples[1])}</span></p>
 <p>Expressão no texto: ${exampleButton(examples[2])}</p></section>`;
}

function home() {
 const resume=lastReading();
 let homeActive=true,searchSequence=0;
 document.title='Lexa — Consulta à legislação brasileira';
 app.innerHTML=`<div class="lexa-home">
 <section class="home-hero" aria-labelledby="home-title">
 <div class="hero-copy"><div class="home-kicker">Biblioteca jurídica gratuita</div><h1 id="home-title">A lei, mais perto.</h1><p>Consulte a legislação brasileira, artigos e súmulas em um só lugar.</p></div>
 <div class="home-search-field">
 <label class="home-search-label" for="library-search">Buscar em todo o acervo</label>
 <div class="search home-search">${icon('search')}<input id="library-search" placeholder="Norma, artigo ou palavra" autocomplete="off"><kbd aria-hidden="true">/</kbd></div></div>
 <div class="home-companion">${searchCompanion(resume)}</div>
 <div class="home-examples" role="group" aria-label="Exemplos de busca"${resume?'':' hidden'}><span>Experimente:</span>${examples.map(exampleButton).join('')}</div>
 <div class="quick-reference" id="quick-reference" aria-label="Resultados por referência" hidden></div>
 <div class="home-edition-stats"><div><strong>${number(laws.length)}</strong><span>legislações</span></div><div><strong>${number(sumulas.length)}</strong><span>coleções de súmulas e OJs</span></div></div>
 </section>
 <section class="home-library" aria-labelledby="home-library-title">
 <div class="home-library-heading"><h2 id="home-library-title">Explore o acervo</h2>${recentUpdatesSection()}</div>
 <div id="home-browse-heading"><div class="home-tabs" role="tablist" aria-label="Acervo">${Object.entries(libraryTabs).map(([id,label])=>`<button type="button" id="home-tab-${id}" data-home-tab="${id}" role="tab" aria-controls="cards" aria-selected="${mode===id}" tabindex="${mode===id?0:-1}">${label}</button>`).join('')}</div></div>
 <div id="home-search-options" class="home-search-options" hidden><label for="home-search-area">Filtrar resultados por área</label><select id="home-search-area">${searchAreas.map(value=>`<option>${value}</option>`).join('')}</select></div>
 <p id="library-results" class="library-results" role="status"></p><div id="cards"></div><div id="text-results" class="text-results"></div>
 </section></div>`;
 const input=document.querySelector('#library-search');
 const cards=document.querySelector('#cards');
 const browseHeading=document.querySelector('#home-browse-heading');
 const searchOptions=document.querySelector('#home-search-options');
 const searchAreaSelect=document.querySelector('#home-search-area');
 input.value=libraryQuery;
 searchAreaSelect.value=searchArea;
 const clearResume=()=>{
  const card=document.querySelector('.home-companion');
  if(card.contains(document.activeElement))input.focus();
  card.innerHTML=searchCompanion(null);
  document.querySelector('.home-examples').hidden=true;
 };
 document.querySelector('#forget-reading')?.addEventListener('click',()=>{try{localStorage.removeItem('lexa-last-reading');}catch{}clearResume();input.focus();});
 const inSearchArea=code=>searchArea===allAreas||code.area.includes(searchArea);
 const findReferences=query=>{
  const references=searchLibraryReferences(query);
  return references===null?null:parseReference(query)?.codeId?references:references.filter(({code})=>inSearchArea(code));
 };
 let textGroups=[],textAllWords=false,visibleCounts=new Map(),currentQuery='',lastPartial=null;
 const renderRetry=()=>{
  const results=document.querySelector('#text-results');
  const existing=results.querySelector('#retry-search');
  if(existing){existing.onclick=draw;return;}
  const button=document.createElement('button');
  button.type='button';
  button.className='text-more';
  button.id='retry-search';
  button.textContent='Tentar novamente';
  button.onclick=draw;
  results.append(button);
 };
 const draw=async()=>{
  const sequence=++searchSequence;
  currentQuery=input.value.trim();libraryQuery=input.value;
  const q=normalize(currentQuery);
  const quick=document.querySelector('#quick-reference');
  const status=document.querySelector('#library-results');
  const results=document.querySelector('#text-results');
  browseHeading.hidden=Boolean(q);
  if(q){cards.removeAttribute('role');cards.removeAttribute('aria-labelledby');}
  cards.innerHTML='';
  results.innerHTML='';
  quick.hidden=true;
  quick.innerHTML='';
  visibleCounts=new Map();
  lastPartial=null;
  const ref=parseReference(currentQuery);
  if(!q||ref?.codeId){searchArea=allAreas;searchAreaSelect.value=allAreas;}
  searchOptions.hidden=Boolean(ref?.codeId)||(!ref&&q.length<2);
  const selected=ref?.codeId?collections.filter(code=>code.id===ref.codeId):ref?.kind==='sumula'?collections.filter(code=>['sv','stf','stj','tst'].includes(code.id)&&inSearchArea(code)):ref?.kind==='oj'?collections.filter(code=>code.id.startsWith('oj-')&&inSearchArea(code)):collections.filter(inSearchArea);
  if(!q){status.textContent='';browse();return {complete:true,references:null};}
  const filtered=!ref?searchLibraryCollections(currentQuery,selected):[];
  if(filtered.length)cards.innerHTML=`<section class="home-listing" aria-label="Coleções encontradas"><div class="home-panel-heading"><h3>Coleções encontradas</h3><span>${number(filtered.length)}</span></div>${collectionLinks(filtered)}</section>`;
  let loadedPool=selected,loadResult={loaded:selected,failed:[],error:null,aborted:false};
  if((ref||q.length>=2)&&selected.some(code=>!code.searchIndex)){
   const label=ref?'Carregando referências':'Carregando índice';
   status.textContent=`${label}…`;
   loadResult=await loadSearchIndexes(selected,{
    allowPartial:true,
    isActive:()=>homeActive&&sequence===searchSequence,
    onProgress:(done,total)=>{if(homeActive&&sequence===searchSequence)status.textContent=`${label} (${done}/${total})…`;}
   });
   if(loadResult.aborted||!homeActive||sequence!==searchSequence)return {complete:false,aborted:true,references:null};
   loadedPool=loadResult.loaded;
  }
  const isPartial=loadResult.failed.length>0;
  if(ref){
   if(isPartial){
    const partialRefs=loadedPool.length?searchLibraryReferences(q,loadedPool):[];
    quick.hidden=partialRefs.length===0;
    quick.innerHTML=partialRefs.length?partialRefs.map(({code,article})=>`<a href="${codeHref(code,article.id)}"><span><strong>${articleLabel(article)}</strong><small>${escape(code.name)}</small></span><b aria-hidden="true">→</b></a>`).join(''):'';
    status.textContent=loadedPool.length
     ?`Resultado parcial (${loadedPool.length} de ${selected.length} coleções carregadas) · ${partialRefs.length} ${partialRefs.length===1?'referência encontrada':'referências encontradas'} — ${loadFailureText(loadResult.error)}`
     :loadFailureText(loadResult.error);
    renderRetry();
    return {complete:false,references:null};
   }
   const references=findReferences(q);
   quick.hidden=references===null;
   quick.innerHTML=references.length?references.map(({code,article})=>`<a href="${codeHref(code,article.id)}"><span><strong>${articleLabel(article)}</strong><small>${escape(code.name)}</small></span><b aria-hidden="true">→</b></a>`).join(''):'<p>Referência não encontrada. Confira o número e a sigla.</p>';
   status.textContent=`${references.length} ${references.length===1?'referência encontrada':'referências encontradas'}`;
   return {complete:true,references};
  }
  if(q.length<2){
   textGroups=[];textAllWords=false;
   status.textContent=`Digite pelo menos 2 caracteres para buscar nos textos.${filtered.length?' · '+filtered.length+' coleção(ões) pelo nome, número ou descrição':''}`;
   return {complete:true,references:null};
  }
  if(isPartial&&loadedPool.length===0){
   textGroups=[];textAllWords=false;
   status.textContent=`${loadFailureText(loadResult.error)}${filtered.length?' · '+filtered.length+' coleção(ões) exibida(s) pelo nome, número ou descrição':''}`;
   renderRetry();
   return {complete:false,references:null};
  }
  const searchResult=searchLibraryTextWithMode(currentQuery,searchArea,loadedPool);
  textGroups=sortLibraryGroups(searchResult.groups);
  textAllWords=searchResult.allWords;
  lastPartial=isPartial?{loaded:loadedPool.length,total:selected.length,error:loadResult.error}:null;
  const count=textGroups.reduce((sum,group)=>sum+group.matches.length,0);
  status.textContent=`${isPartial?`Resultado parcial (${loadedPool.length} de ${selected.length} coleções carregadas) · `:''}${number(count)} ${count===1?'entrada encontrada':'entradas encontradas'} nos textos · ${textGroups.length} ${textGroups.length===1?'coleção':'coleções'}${textAllWords?' · busca por todas as palavras (não é frase exata)':''}${filtered.length?' · '+filtered.length+' coleção(ões) pelo nome, número ou descrição':''}${isPartial?' — '+loadFailureText(loadResult.error):''}`;
  drawTextResults();
  if(isPartial)renderRetry();
  return {complete:!isPartial,references:null};
 };
 function drawTextResults(){
  const results=document.querySelector('#text-results');
  if(normalize(currentQuery).length<2){results.innerHTML='';return;}
  const partialText=lastPartial?`Resultado parcial: ${lastPartial.loaded} de ${lastPartial.total} coleções carregadas. `:'';
  results.innerHTML=textGroups.length?`<div class="text-search-heading"><h2>Ocorrências nos textos</h2><p>${partialText}${textAllWords?`Sem ocorrência exata para “${escape(currentQuery)}”. Mostrando entradas que contêm todas as palavras (não é frase exata). `:''}Grupos ordenados por relevância (título, texto e depois notas ou trechos riscados), mantendo a ordem dos dispositivos em cada coleção.</p></div>`+textGroups.map(({code,matches})=>{
   const limit=visibleCounts.get(code.id)||4;
   return `<section class="text-result-group" aria-labelledby="search-group-${escape(code.id)}"><div class="text-group-heading"><h3 id="search-group-${escape(code.id)}">${escape(code.name)}</h3><span>${number(matches.length)} ${matches.length===1?'entrada':'entradas'}</span></div><ul>${matches.slice(0,limit).map(({article,match})=>{
    const excerpt=libraryExcerpt(match),riscado=excerpt.runs.some(run=>run.deleted);
    const status=articleStatusLabel(article);
    const notesBadge=match.kind==='notes'?'<span class="search-badge">Ocorrência em precedentes, jurisprudência ou observações</span>':match.hasNotesOnlyTerm?'<span class="search-badge">Parte das palavras ocorre apenas em precedentes, jurisprudência ou observações</span>':'';
    const deletedBadge=match.deleted?'<span class="search-badge">Ocorrência em trecho riscado na fonte</span>':match.hasDeletedOnlyTerm?'<span class="search-badge">Parte das palavras ocorre apenas em trecho riscado na fonte</span>':riscado?'<span class="search-badge">Contém trecho riscado na fonte</span>':'';
    return `<li><a class="text-result" href="${codeHref(code,article.id)}?q=${encodeURIComponent(currentQuery)}"><div class="text-result-title"><strong>${articleLabel(article)}</strong><span aria-hidden="true">→</span></div>${status?`<span class="search-badge">${status} — conforme a edição</span>`:''}${match.kind==='title'?'<span class="search-badge">Ocorrência no título do artigo</span>':''}${notesBadge}${deletedBadge}<p>${excerpt.leading?'…':''}${excerpt.runs.map(run=>run.deleted?`<del>${highlight(run.text,currentQuery,match.terms)}</del>`:highlight(run.text,currentQuery,match.terms)).join('')}${excerpt.trailing?'…':''}</p><small>${escape(article.section||'')}</small></a></li>`;
   }).join('')}</ul>${matches.length>limit?`<button class="text-more" data-more-code="${escape(code.id)}">Mostrar mais de ${escape(code.short)} · ${number(matches.length-limit)} restantes</button>`:''}</section>`;
  }).join(''):'<div class="empty"><h3>Nenhuma ocorrência nos textos</h3><p>Tente uma expressão mais curta ou selecione outra área. A busca não distingue acentos.</p></div>';
  if(lastPartial)renderRetry();
  results.querySelectorAll('[data-more-code]').forEach(button=>button.onclick=()=>{
   const id=button.dataset.moreCode,previous=visibleCounts.get(id)||4;
   visibleCounts.set(id,previous+6);drawTextResults();
   document.querySelector(`#search-group-${id}`)?.closest('section').querySelectorAll('.text-result')[previous]?.focus({preventScroll:true});
  });
 }
 let searchTimer;
 setCleanup(()=>{clearTimeout(searchTimer);homeActive=false;searchSequence++;});
 input.addEventListener('input',()=>{clearTimeout(searchTimer);searchSequence++;libraryQuery=input.value;if(!input.value.trim()||parseReference(input.value))draw();else searchTimer=setTimeout(draw,150);});
 input.addEventListener('keydown',async event=>{if(event.key==='Enter'){clearTimeout(searchTimer);const submitted=input.value;const outcome=await draw();if(!homeActive||input.value!==submitted||outcome?.aborted)return;const ref=parseReference(submitted);if(ref){if(outcome?.complete&&outcome.references?.length===1)location.hash=codeHref(outcome.references[0].code,outcome.references[0].article.id);}else{const card=cards.querySelector('.home-entry');if(card){const container=cards.querySelector('.home-listing')||card;container.scrollIntoView({block:'nearest'});card.focus({preventScroll:true});}else{const heading=document.querySelector('.text-search-heading h2');if(heading){heading.tabIndex=-1;heading.scrollIntoView({block:'start'});heading.focus({preventScroll:true});}}}}});
 searchAreaSelect.addEventListener('change',()=>{clearTimeout(searchTimer);searchArea=searchAreaSelect.value;draw();});
 document.querySelector('.home-hero').addEventListener('click',event=>{
  const button=event.target.closest('button[data-example]');
  if(!button)return;
  clearTimeout(searchTimer);input.value=button.dataset.example;draw();input.focus({preventScroll:true});
 });
 const tabs=[...document.querySelectorAll('[data-home-tab]')];
 const activateTab=tab=>{
  if(mode===tab.dataset.homeTab)return;
  mode=tab.dataset.homeTab;page=0;browse();
 };
 tabs.forEach((tab,index)=>{
  tab.onclick=()=>activateTab(tab);
  tab.onkeydown=event=>{
   const next={ArrowLeft:(index+tabs.length-1)%tabs.length,ArrowRight:(index+1)%tabs.length,Home:0,End:tabs.length-1}[event.key];
   if(next===undefined)return;
   event.preventDefault();activateTab(tabs[next]);tabs[next].focus();
  };
 });
 cards.onclick=event=>{
  const button=event.target.closest('button');
  if(!button)return;
  const {letter:initial,page:step}=button.dataset;
  if(initial){letter=initial;page=0;browse();cards.querySelector('[data-letter][aria-pressed=true]').focus();}
  if(step){page+=Number(step);browse();cards.querySelector('.home-entry').focus();}
 };
 cards.onchange=event=>{
  if(event.target.id!=='home-area')return;
  area=event.target.value;page=0;browse();document.querySelector('#home-area').focus();
 };
 draw();
 if(resume&&!resume.code.loaded)loadSearchIndex(resume.code).then(()=>{
  if(homeActive&&!articleById(resume.code,resume.article.id))clearResume();
 }).catch(()=>{});
}


return home;
}
