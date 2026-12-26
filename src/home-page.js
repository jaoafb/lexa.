import {articleStatusLabel,escape,number,codeHref,highlight} from './presentation.js';
import {collections,normalize,articleById,articleLabel,parseReference,searchLibraryReferences} from './data.js';
import {initialCatalog} from './collections.js';
import {loadSearchIndexes,loadSearchIndex} from './loading.js';
import {loadFailureText} from './interface-copy.js';
import {searchLibraryText,libraryExcerpt} from './library-search.js';

const directions=[
 {id:'shortcuts',label:'Atalhos',icon:'grid',tradeoff:'Abre as normas mais usadas em um toque, mas as demais exigem mudar de modo.'},
 {id:'areas',label:'Por área',icon:'layers',tradeoff:'Reúne normas relacionadas, mas você precisa saber em que área procurar.'},
 {id:'index',label:'Índice A–Z',icon:'index',tradeoff:'Vai direto à inicial da sigla, mas deixa de lado o contexto por tema.'}
];
const quickIds=['cf','civil','cpc','penal','cpp','clt','cdc','ctn'];
const pageSize=12;
const allAreas='Todas as áreas';
const searchAreas=[allAreas,'Constitucional','Civil','Penal','Processual','Consumidor','Tributário','Trabalho','Infância e Juventude','Mulher','Administrativo','Súmulas'];
const icons={
 search:'<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4.5 4.5"/>',
 grid:'<rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><rect x="14" y="14" width="6" height="6" rx="1"/>',
 layers:'<path d="m12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5M3 16l9 5 9-5"/>',
 index:'<path d="M4 6h16M4 12h16M4 18h16"/>',
 book:'<path d="M4 5h5a3 3 0 0 1 3 3v12a4 4 0 0 0-4-3H4zm16 0h-5a3 3 0 0 0-3 3v12a4 4 0 0 1 4-3h4z"/>',
 arrow:'<path d="M5 12h14m-6-6 6 6-6 6"/>'
};
const icon=name=>`<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${icons[name]}</svg>`;

export function createHomePage({app,lastReading,setCleanup}){
const laws=collections.filter(c=>c.kind!=='sumulas');
const sumulas=collections.filter(c=>c.kind==='sumulas');
const byName=(a,b)=>a.name.localeCompare(b.name,'pt-BR');
const areaNames=[...new Set(laws.map(c=>c.area))].sort((a,b)=>a.localeCompare(b,'pt-BR'));
const areaGroups=new Map(areaNames.map(area=>[area,laws.filter(c=>c.area===area).sort(byName)]));
areaGroups.set('Súmulas e OJs',sumulas);
const quickLaws=quickIds.map(id=>laws.find(code=>code.id===id)).filter(Boolean);
const initials=new Map();
for(const code of [...collections].sort((a,b)=>a.short.localeCompare(b.short,'pt-BR')||byName(a,b))){
 const letter=normalize(code.short).charAt(0).toUpperCase();
 if(!initials.has(letter))initials.set(letter,[]);
 initials.get(letter).push(code);
}
const collectionSearchText=new Map(collections.map(c=>[c.id,normalize([c.name,c.short,c.area,c.description].join(' '))]));
let mode='shortcuts',area='Direito Constitucional',letter=initials.keys().next().value,page=0,libraryQuery='',searchArea=allAreas;
function recentUpdatesSection(){
 // This build projection contains only incorporated textual changes, not baselines or processing events.
 const events=(initialCatalog?.recentUpdates||[]).filter(event=>event.totalChanges>0&&collections.some(code=>code.id===event.codeId));
 return events.length?'<a class="legislative-indicator" href="#/atualizacoes" aria-label="Consultar alterações legislativas registradas">Alterações<span class="indicator-full"> registradas</span> ↗</a>':'';
}

function collectionLinks(codes){
 return `<ul class="home-links">${codes.map(c=>`<li><a class="code-card home-entry" href="${codeHref(c)}"><span class="home-sigla">${escape(c.short)}</span><span class="home-entry-name">${escape(c.name)}</span>${icon('arrow')}</a>${c.id==='cf'&&initialCatalog?.amendments?'<a class="home-amendments" href="#/emendas">Emendas Constitucionais ↗</a>':''}</li>`).join('')}</ul>`;
}

function listing(codes,title){
 const start=page*pageSize,end=Math.min(start+pageSize,codes.length);
 return `<section class="home-panel home-listing" aria-label="${escape(title)}"><div class="home-panel-heading"><h3>${escape(title)}</h3><span role="status">${codes.length>pageSize?`${start+1}–${end} de `:''}${number(codes.length)}</span></div>${collectionLinks(codes.slice(start,end))}${codes.length>pageSize?`<div class="home-pages" role="group" aria-label="Páginas da lista"><button type="button" data-page="-1" ${page===0?'disabled':''}>← Anterior</button><button type="button" data-page="1" ${end===codes.length?'disabled':''}>Próxima →</button></div>`:''}</section>`;
}

function browse(){
 const cards=document.querySelector('#cards');
 document.querySelectorAll('[data-direction]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.direction===mode)));
 document.querySelector('#home-tradeoff').textContent=directions.find(direction=>direction.id===mode).tradeoff;
 if(mode==='shortcuts'){
  cards.innerHTML=`<div class="home-shelves"><section class="home-panel" aria-labelledby="quick-laws"><div class="home-panel-heading"><h3 id="quick-laws">Normas de referência</h3><span>Acesso direto</span></div>${collectionLinks(quickLaws)}</section><section class="home-panel home-paths" aria-labelledby="other-collections"><div class="home-panel-heading"><h3 id="other-collections">Mais do acervo</h3></div><button type="button" data-path="laws">${icon('layers')}<span><strong>Todas as áreas</strong><small>${number(laws.length)} legislações por tema</small></span>${icon('arrow')}</button><button type="button" data-path="sumulas">${icon('book')}<span><strong>Súmulas e OJs</strong><small>${number(sumulas.length)} coleções</small></span>${icon('arrow')}</button></section></div>`;
 }else if(mode==='areas'){
  cards.innerHTML=`<div class="home-directory"><div class="home-panel home-directory-control"><label for="home-area">Escolha uma área</label><select id="home-area">${[...areaGroups.keys()].map(value=>`<option value="${escape(value)}"${value===area?' selected':''}>${escape(value)}</option>`).join('')}</select></div>${listing(areaGroups.get(area),area)}</div>`;
 }else{
  cards.innerHTML=`<div class="home-alphabet" role="group" aria-label="Inicial da sigla">${[...initials.keys()].map(value=>`<button type="button" data-letter="${escape(value)}" aria-pressed="${value===letter}">${escape(value)}</button>`).join('')}</div>${listing(initials.get(letter),`Siglas com ${letter}`)}`;
 }
}

const engraving=`<svg class="home-engraving" viewBox="0 0 340 245" fill="none" aria-hidden="true">
 <defs><pattern id="lexa-hatch" width="5" height="5" patternUnits="userSpaceOnUse"><path d="M0 5 5 0" stroke="currentColor" stroke-width=".4"/></pattern><pattern id="lexa-grid" width="22" height="22" patternUnits="userSpaceOnUse"><path d="M22 0H0v22" stroke="currentColor" stroke-width=".45" opacity=".36"/></pattern></defs>
 <path fill="url(#lexa-grid)" d="M0 0h340v245H0z"/><circle cx="188" cy="117" r="91" stroke="currentColor" opacity=".4"/><circle cx="188" cy="117" r="102" stroke="currentColor" stroke-dasharray="2 5" opacity=".46"/>
 <g transform="translate(77 50)" stroke="currentColor" stroke-linejoin="round">
  <path d="M8 76 108 28l106 49-105 53L8 84zm0 8v15l101 48 105-53V77M8 99l101 48v-17" fill="url(#lexa-hatch)"/>
  <path d="M0 62 104 12l111 49-104 51L0 70zm0 8v13l111 52 104-52V61M0 83l111 52v-23m7 7 86-43m-86 49 86-43" fill="var(--home-forest)"/>
  <path d="M12 50 111 0l106 47-102 52L12 58zm0 8v14l103 49 102-52V47M12 72l103 49V99m6 8 86-44m-86 51 86-44" fill="var(--home-forest)"/>
  <path d="m30 49 81-41 87 39-83 42zm9 2 72-36 78 33-74 35z" opacity=".75"/>
  <path d="m77 49 34-17 36 16-33 17zm24 0 11-6 12 5-11 6z" fill="url(#lexa-hatch)"/>
  <path d="M3 12v12m-6-6H9m217 99v12m-6-6h12M40 126v10m-5-5h10" opacity=".8"/>
 </g></svg>`;

function home() {
 const resume=lastReading();
 let homeActive=true,searchSequence=0;
 document.title='Lexa — Consulta à legislação brasileira';
 app.innerHTML=`<div class="lexa-home">
 <section class="home-hero" aria-labelledby="home-title">
 <div class="hero-copy"><div class="home-kicker">Biblioteca jurídica gratuita</div><h1 id="home-title">A lei, mais perto.</h1><p>Consulte a legislação brasileira, artigos e súmulas em um só lugar.</p>
 <label class="home-search-label" for="library-search">Buscar em todo o acervo</label>
 <div class="search home-search">${icon('search')}<input id="library-search" placeholder="Norma, artigo ou palavra" autocomplete="off"><kbd aria-hidden="true">/</kbd></div>
 <div class="home-examples" role="group" aria-label="Exemplos de busca"><span>Experimente:</span>${['Art. 5 CF','SV 13','dignidade'].map(query=>`<button type="button" data-example="${escape(query)}">${escape(query)}</button>`).join('')}</div>
 <div class="quick-reference" id="quick-reference" aria-label="Resultados por referência" hidden></div></div>
 <div class="home-edition"><span class="home-edition-label">Lexa / Biblioteca digital</span>${engraving}<div class="home-edition-stats"><div><strong>${number(laws.length)}</strong><span>legislações</span></div><div><strong>${number(sumulas.length)}</strong><span>coleções de súmulas e OJs</span></div></div></div>
 </section>
 ${resume?`<section class="resume-reading" aria-label="Continuar leitura"><a class="resume-link" href="${codeHref(resume.code,resume.article.id)}">${icon('book')}<span><strong>Continuar leitura</strong><span>${escape(resume.code.name)} · ${articleLabel(resume.article)}</span></span>${icon('arrow')}</a><button id="forget-reading" type="button" aria-label="Remover esta consulta da página inicial">×</button></section>`:''}
 <section class="home-library" aria-labelledby="home-library-title">
 <div class="home-library-heading"><div><div class="home-kicker">Biblioteca / Acervo</div><h2 id="home-library-title">Explore o acervo</h2></div>${recentUpdatesSection()}</div>
 <div id="home-browse-heading"><div class="home-directions"><div class="home-mode-control" role="group" aria-label="Modo de navegação">${directions.map(direction=>`<button type="button" data-direction="${direction.id}" aria-controls="cards" aria-pressed="${mode===direction.id}">${icon(direction.icon)}${direction.label}</button>`).join('')}</div><p id="home-tradeoff" role="status"></p></div></div>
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
 document.querySelector('#forget-reading')?.addEventListener('click',()=>{try{localStorage.removeItem('lexa-last-reading');}catch{}document.querySelector('.resume-reading').remove();input.focus();});
 const inSearchArea=code=>searchArea===allAreas||code.area.includes(searchArea);
 const findReferences=query=>{
  const references=searchLibraryReferences(query);
  return references===null?null:parseReference(query)?.codeId?references:references.filter(({code})=>inSearchArea(code));
 };
 let textGroups=[],visibleCounts=new Map(),currentQuery='';
 const draw=async()=>{
  const sequence=++searchSequence;
  currentQuery=input.value.trim();libraryQuery=input.value;
  const q=normalize(currentQuery);
  browseHeading.hidden=Boolean(q);
  cards.innerHTML='';
  document.querySelector('#text-results').innerHTML='';
  visibleCounts=new Map();
  const ref=parseReference(currentQuery);
  if(!q||ref?.codeId){searchArea=allAreas;searchAreaSelect.value=allAreas;}
  searchOptions.hidden=Boolean(ref?.codeId)||(!ref&&q.length<2);
  const selected=ref?.codeId?collections.filter(code=>code.id===ref.codeId):collections.filter(inSearchArea);
  if((ref||q.length>=2)&&selected.some(code=>!code.searchIndex)){
   document.querySelector('#quick-reference').hidden=true;
   const status=document.querySelector('#library-results');
   status.textContent=ref?'Carregando referências…':'Carregando índice…';
   try{await loadSearchIndexes(selected);}catch(error){
    if(homeActive&&sequence===searchSequence){status.textContent=loadFailureText(error);document.querySelector('#text-results').innerHTML='<button class="text-more" id="retry-search">Tentar novamente</button>';document.querySelector('#retry-search').onclick=draw;}
    return;
   }
   if(!homeActive||sequence!==searchSequence)return;
  }
  const references=findReferences(q);
  const quick=document.querySelector('#quick-reference');
  quick.hidden=references===null;
  quick.innerHTML='';
  if(references!==null){
   quick.innerHTML=references.length?references.map(({code,article})=>`<a href="${codeHref(code,article.id)}"><span><strong>${articleLabel(article)}</strong><small>${escape(code.name)}</small></span><b aria-hidden="true">→</b></a>`).join(''):'<p>Referência não encontrada. Confira o número e a sigla.</p>';
   document.querySelector('#library-results').textContent=`${references.length} ${references.length===1?'referência encontrada':'referências encontradas'}`;
   return;
  }
  document.querySelector('#library-results').textContent='';
  if(!q){browse();return;}
  const filtered=selected.filter(c=>collectionSearchText.get(c.id).includes(q));
  if(filtered.length)cards.innerHTML=`<section class="home-panel" aria-label="Coleções encontradas"><div class="home-panel-heading"><h3>Coleções encontradas</h3><span>${number(filtered.length)}</span></div>${collectionLinks(filtered)}</section>`;
  textGroups=q.length>=2?searchLibraryText(currentQuery,searchArea):[];
  const count=textGroups.reduce((sum,group)=>sum+group.matches.length,0);
  if(q){
   document.querySelector('#library-results').textContent=q.length<2?'Digite pelo menos 2 caracteres para buscar nos textos.':`${number(count)} ${count===1?'entrada encontrada':'entradas encontradas'} nos textos · ${textGroups.length} ${textGroups.length===1?'coleção':'coleções'}${filtered.length?' · '+filtered.length+' coleção(ões) pelo nome ou descrição':''}`;
   drawTextResults();
  }
 };
 function drawTextResults(){
  const results=document.querySelector('#text-results');
  if(normalize(currentQuery).length<2){results.innerHTML='';return;}
  results.innerHTML=textGroups.length?`<div class="text-search-heading"><h2>Ocorrências nos textos</h2><p>Resultados por coleção, na ordem dos dispositivos. Redações riscadas e notas de aplicação também podem aparecer, com identificação.</p></div>`+textGroups.map(({code,matches})=>{
   const limit=visibleCounts.get(code.id)||4;
   return `<section class="text-result-group" aria-labelledby="search-group-${escape(code.id)}"><div class="text-group-heading"><h3 id="search-group-${escape(code.id)}">${escape(code.name)}</h3><span>${number(matches.length)} ${matches.length===1?'entrada':'entradas'}</span></div><ul>${matches.slice(0,limit).map(({article,match})=>{
    const excerpt=libraryExcerpt(match),riscado=excerpt.runs.some(run=>run.deleted);
    const status=articleStatusLabel(article);
    return `<li><a class="text-result" href="${codeHref(code,article.id)}?q=${encodeURIComponent(currentQuery)}"><div class="text-result-title"><strong>${articleLabel(article)}</strong><span aria-hidden="true">→</span></div>${status?`<span class="search-badge">${status} — conforme a edição</span>`:''}${match.kind==='notes'?'<span class="search-badge">Ocorrência em precedentes, jurisprudência ou observações</span>':match.kind==='title'?'<span class="search-badge">Ocorrência no título do artigo</span>':''}${match.deleted?'<span class="search-badge">Ocorrência em trecho riscado na fonte</span>':riscado?'<span class="search-badge">Contém trecho riscado na fonte</span>':''}<p>${excerpt.leading?'…':''}${excerpt.runs.map(run=>run.deleted?`<del>${highlight(run.text,currentQuery)}</del>`:highlight(run.text,currentQuery)).join('')}${excerpt.trailing?'…':''}</p><small>${escape(article.section||'')}</small></a></li>`;
   }).join('')}</ul>${matches.length>limit?`<button class="text-more" data-more-code="${escape(code.id)}">Mostrar mais de ${escape(code.short)} · ${number(matches.length-limit)} restantes</button>`:''}</section>`;
  }).join(''):'<div class="empty"><h3>Nenhuma ocorrência nos textos</h3><p>Tente uma expressão mais curta ou selecione outra área. A busca não distingue acentos.</p></div>';
  results.querySelectorAll('[data-more-code]').forEach(button=>button.onclick=()=>{
   const id=button.dataset.moreCode,previous=visibleCounts.get(id)||4;
   visibleCounts.set(id,previous+6);drawTextResults();
   document.querySelector(`#search-group-${id}`)?.closest('section').querySelectorAll('.text-result')[previous]?.focus({preventScroll:true});
  });
 }
 let searchTimer;
 setCleanup(()=>{clearTimeout(searchTimer);homeActive=false;searchSequence++;});
 input.addEventListener('input',()=>{clearTimeout(searchTimer);searchSequence++;libraryQuery=input.value;if(!input.value.trim()||parseReference(input.value))draw();else searchTimer=setTimeout(draw,150);});
 input.addEventListener('keydown',async event=>{if(event.key==='Enter'){clearTimeout(searchTimer);const submitted=input.value;await draw();if(!homeActive||input.value!==submitted)return;const results=findReferences(submitted);if(results?.length===1){location.hash=codeHref(results[0].code,results[0].article.id);}else if(results===null){const heading=document.querySelector('.text-search-heading h2');if(heading){heading.tabIndex=-1;heading.scrollIntoView({block:'start'});heading.focus({preventScroll:true});}}}});
 searchAreaSelect.addEventListener('change',()=>{clearTimeout(searchTimer);searchArea=searchAreaSelect.value;draw();});
 document.querySelectorAll('[data-example]').forEach(button=>button.onclick=()=>{clearTimeout(searchTimer);input.value=button.dataset.example;draw();input.focus({preventScroll:true});});
 document.querySelectorAll('[data-direction]').forEach(button=>button.onclick=()=>{mode=button.dataset.direction;page=0;browse();});
 cards.onclick=event=>{
  const button=event.target.closest('button');
  if(!button)return;
  const {path,letter:initial,page:step}=button.dataset;
  if(path){mode='areas';area=path==='sumulas'?'Súmulas e OJs':areaNames[0];page=0;browse();document.querySelector('#home-area').focus();}
  if(initial){letter=initial;page=0;browse();cards.querySelector('[data-letter][aria-pressed=true]').focus();}
  if(step){page+=Number(step);browse();cards.querySelector('.home-entry').focus();}
 };
 cards.onchange=event=>{
  if(event.target.id!=='home-area')return;
  area=event.target.value;page=0;browse();document.querySelector('#home-area').focus();
 };
 draw();
 if(resume&&!resume.code.loaded)loadSearchIndex(resume.code).then(()=>{
  if(homeActive&&!articleById(resume.code,resume.article.id))document.querySelector('.resume-reading')?.remove();
 }).catch(()=>{});
}


return home;
}
