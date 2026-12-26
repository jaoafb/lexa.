import {setupReadingPreferences} from './reader-preferences.js';
import {setupLegislativeHistory} from './legislative-history.js';
import {sourceLink} from './legislative-history-model.js';
import {setupReaderSearch} from './reader-search.js';
import {readerModel} from './reader-model.js';
import {articleCopyText} from './copy.js';
import {getArticleNotes,addNote,updateNote,deleteNote,defaultNoteTitle,formatNoteDateTime,generateNoteId,getArticleMarks,toggleMark,clearMarksInRange,parseTagsList,collectAllTags,tagKey} from './user-notes.js';
import {captureSelectionAnchor,decorateArticleMarks,highlightLinkedNotes} from './text-marks.js';
import {renderNoteTextWithRefs,setupReferencePreview} from './note-references.js';
import {setupSplitReader} from './split-reader.js';
import {sectionPath,unitKind} from './structure.js';
import {normalize,searchArticles,articleById,articleLabel,parseReference,searchLibraryReferences} from './data.js';
import {articleStatusLabel,escape,number,codeHref,feedbackHref,collectionDate,editionSource,articleEditionSource,editionProviderName,sourcePanel,highlight,sectionHeadings} from './presentation.js';

export function reader(code, requested, params, context) {
 const {app,state,readingPreferences,storageWrite,historyArticleIds,copyContent,toast}=context;
 let target=requested?articleById(code,requested):null;
 let scope=target?.scope || (params.get('scope')==='adct'?'adct':'main');
 let query=params.get('q') || (requested&&!target?requested:'');
 let onlySaved=params.get('saved')==='1';
 let page=0, sectionId=null;
 const pageSize=15;
 document.title=`${escape(code.short)} · ${escape(code.name)} — Lexa`;
 const source=code.source;
 let sourceScope=scope;
 const sourceForScope=editionSource(source,scope);
 function articleSource(article){
  const document=articleEditionSource(source,article);
  if(['official_html','official_stf'].includes(document.kind)){
   return `<a href="${escape(document.url||code.url)}" target="_blank" rel="noopener noreferrer">Fonte: ${editionProviderName(document,code)} ↗</a> · coleta em ${collectionDate(document)}${document.reviewNote?' · '+escape(document.reviewNote):''}`;
  }
  return escape(document.filename)+' · página '+article.page+(article.endPage&&article.endPage!==article.page?' a '+article.endPage:'');
 }
 function articleReview(article){
  const review=article.documentaryReview;
  if(!review)return '';
  const url=sourceLink(review.source.url);
  const link=url?` <a href="${escape(url)}" target="_blank" rel="noopener noreferrer">${escape(review.source.label)} ↗</a>`:'';
  return `<p class="reading-notice article-review">${escape(review.text)}${link}</p>`;
 }
 const isSumula=code.kind==='sumulas';
 app.innerHTML=`<section class="reader-top"><a class="back" href="#">← Voltar à biblioteca</a><div class="eyebrow">${escape(code.area)}</div><h1>${escape(code.name)}</h1><p>${escape(code.law)} <span>·</span> <a href="#/atualizacoes?codigo=${escape(code.id)}">Histórico de versões</a> <span>·</span> <a data-edition-source href="${escape(sourceForScope.url||code.url)}" target="_blank" rel="noopener noreferrer">Fonte oficial ↗</a></p><div class="reading-notice"><span class="edition-label">Edição consultada</span><strong>${escape(source.edition)}</strong> <br>${['official_html','official_stf'].includes(source.kind)?'Coleta da fonte oficial · '+collectionDate(source):isSumula?'Data de consulta declarada no PDF · 16/10/2026':'Importação do PDF fornecido · '+source.importedAt.split('-').reverse().join('/')} · ${code.kind==='amendment'?'Data de coleta não certifica vigência.':'Confira as notas de vigência.'}</div><details class="source-details"><summary>Sobre esta edição e a fonte de origem</summary><div data-edition-source-panel>${sourcePanel(sourceForScope)}</div></details></section><div class="reader-layout"><aside><details id="reader-index" class="reader-index" ${window.innerWidth>700?'open':''}><summary>${isSumula?'Índice das súmulas':'Índice da legislação'}</summary><p class="index-note">${isSumula?'Escolha um intervalo para navegar pelas súmulas.':'Expanda as divisões e escolha o trecho que deseja ler.'}</p><div id="index-list"></div></details></aside><section class="reading">${code.id==='cf'?'<div class="scope-tabs" role="group" aria-label="Parte da Constituição"><button data-scope="main">Constituição</button><button data-scope="adct">ADCT</button></div>':''}<div class="reading-controls"><div class="reading-context"><nav class="reading-position reader-breadcrumb" aria-label="Localização na legislação"><ol><li><strong>${escape(code.short)}</strong></li>${code.id==='cf'?'<li id="reading-scope">Constituição Federal</li>':''}<li id="reading-location" aria-current="location">Leitura</li></ol></nav><button id="focus-mode" aria-pressed="false" aria-label="Ativar modo de foco">Foco</button></div><div class="reading-toolbar"><button class="mobile-search-toggle" aria-label="Buscar nesta coleção" aria-controls="article-search-field" aria-expanded="false">Buscar</button><div id="article-search-field" class="reader-search-field"><label class="field-label" for="article-search">${isSumula?'Buscar nestas súmulas':'Buscar nesta legislação'}</label><div class="search"><span aria-hidden="true">⌕</span><input id="article-search" placeholder="${isSumula?'Buscar expressão ou súmula (ex.: SV 13)':'Artigo ou palavra deste texto'}" aria-label="${isSumula?'Buscar nestas súmulas':'Buscar nesta legislação'}"></div></div><button class="mobile-index-toggle" aria-controls="reader-index" aria-expanded="false">Índice</button></div><details class="reading-settings"><summary><span class="settings-label">Ajustes<span class="settings-label-long"> de leitura</span></span> <span id="font-size" role="status"></span></summary><div class="reading-adjustments"><div class="font-controls" role="group" aria-label="Tamanho da fonte"><button id="font-down" aria-label="Diminuir fonte">A−</button><button id="font-up" aria-label="Aumentar fonte">A+</button></div><div class="reading-spacing-control"><label for="reading-spacing">Espaçamento</label><select id="reading-spacing"><option value="standard">Padrão</option><option value="comfortable">Confortável</option><option value="wide">Amplo</option></select></div><button id="reset-reading">Restaurar ajustes de leitura</button></div></details></div><div class="reader-options"><button id="saved-filter" aria-pressed="${onlySaved}">${onlySaved?'Mostrar todos':'Somente favoritos'}</button><button id="clear-section" hidden>Limpar divisão selecionada ×</button><span id="results-label" role="status"></span></div><div id="introduction"></div><div id="articles"></div><nav class="pagination" aria-label="Páginas de leitura"><button id="previous-page">← Anteriores</button><span id="page-label"></span><button id="next-page">Próximos →</button></nav></section></div><dialog class="reading-sheet" aria-labelledby="reading-sheet-title"><div class="sheet-handle" aria-hidden="true"></div><div class="sheet-heading"><h2 id="reading-sheet-title">Ajustes de leitura</h2><button class="sheet-close" aria-label="Fechar ajustes de leitura">Fechar</button></div><div class="sheet-controls"></div></dialog>`;
 const input=document.querySelector('#article-search');input.value=query;
 const sheet=document.querySelector('.reading-sheet');
 document.querySelector('.reading').append(sheet);
 let active=true, positionTimer, focusMode=false,searchUI=null;
 const reading=document.querySelector('.reading');
 const controls=document.querySelector('.reading-controls');
 const updateReadingOffset=()=>reading.style.setProperty('--reading-offset',Math.ceil(controls.getBoundingClientRect().height+24)+'px');
 const controlsObserver=typeof ResizeObserver!=='undefined'?new ResizeObserver(updateReadingOffset):null;
 controlsObserver?.observe(controls);updateReadingOffset();
 function rememberPosition(){
  if(!active||sheet.open||indexPanel.open||searchUI?.isOpen||legislativeHistory.isOpen)return;
  const entries=[...document.querySelectorAll('#articles .article')];
  const line=Math.min(window.innerHeight*0.45,300);
  const current=entries.find(el=>{const rect=el.getBoundingClientRect();return rect.bottom>line&&rect.top<=line;});
  if(current){storageWrite('lexa-last-reading',{codeId:code.id,articleId:current.id.slice(4)});updateLocation(current.dataset.sectionId);}
 }
 const onScroll=()=>{clearTimeout(positionTimer);positionTimer=setTimeout(rememberPosition,180);};
 window.addEventListener('scroll',onScroll,{passive:true});
 state.cleanupReader=()=>{rememberPosition();controlsObserver?.disconnect();active=false;clearTimeout(positionTimer);window.removeEventListener('scroll',onScroll);document.body.classList.remove('reading-focus');};
 const {applyPreferences}=setupReadingPreferences({reading,controls,sheet,readingPreferences,storageWrite,toast,getPanelState:()=>panelState});
 const focusButton=document.querySelector('#focus-mode');
 const mobile=window.matchMedia('(max-width:700px)');
 const settings=document.querySelector('.reading-settings');
 const summary=settings.querySelector('summary');
 const adjustments=settings.querySelector('.reading-adjustments');
 const size=document.querySelector('#font-size');
 const searchButton=document.querySelector('.mobile-search-toggle');
 let panelState=null,desktopSettingsOpen=window.innerWidth>700?settings.open:true;
 function closeSettings(restoreFocus=true){
  if(!panelState)return;
  const previous=panelState;panelState=null;
  sheet.close();
  settings.append(adjustments);summary.append(size);
  document.body.style.cssText=previous.bodyStyle;
  window.scrollTo({left:previous.x,top:previous.y,behavior:'instant'});
  summary.setAttribute('aria-expanded','false');
  if(restoreFocus)summary.focus({preventScroll:true});
 }
 function openSettings(){
  if(!mobile.matches||sheet.open)return;
  searchUI?.close(false);closeIndex(false);
  panelState={x:window.scrollX,y:window.scrollY,bodyStyle:document.body.style.cssText};
  sheet.querySelector('.sheet-controls').append(size,adjustments);
  document.body.style.position='fixed';document.body.style.top=-panelState.y+'px';
  document.body.style.left='0';document.body.style.right='0';
  settings.open=false;summary.setAttribute('aria-expanded','true');
  sheet.showModal();sheet.querySelector('.sheet-close').focus({preventScroll:true});
 }
 summary.addEventListener('click',event=>{if(mobile.matches){event.preventDefault();openSettings();}});
 sheet.querySelector('.sheet-close').onclick=()=>closeSettings();
 sheet.addEventListener('cancel',event=>{event.preventDefault();closeSettings();});
 sheet.addEventListener('close',()=>{if(!sheet.open)closeSettings();});
 sheet.addEventListener('keydown',event=>{
  if(event.key!=='Tab')return;
  const buttons=[...sheet.querySelectorAll('button:not(:disabled),select:not(:disabled)')].filter(el=>el.getClientRects().length);
  const destination=event.shiftKey&&document.activeElement===buttons[0]?buttons.at(-1):
   !event.shiftKey&&document.activeElement===buttons.at(-1)?buttons[0]:null;
  if(destination){event.preventDefault();destination.focus({preventScroll:true});}
 });
 let outside=false,drag=null;
 sheet.addEventListener('pointerdown',event=>{
  const rect=sheet.getBoundingClientRect();
  outside=event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom;
  if(event.isPrimary&&event.button===0&&event.target.closest('.sheet-handle,.sheet-heading')&&!event.target.closest('button')){
   drag={id:event.pointerId,x:event.clientX,y:event.clientY};sheet.setPointerCapture(event.pointerId);
  }
 });
 sheet.addEventListener('pointerup',event=>{
  const rect=sheet.getBoundingClientRect();
  const isOutside=event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom;
  if(outside&&isOutside)closeSettings();
  if(drag&&event.pointerId===drag.id){
   if(event.clientY-drag.y>60&&Math.abs(event.clientX-drag.x)<(event.clientY-drag.y)*0.7)closeSettings();
   drag=null;
  }
  outside=false;
 });
 sheet.addEventListener('pointercancel',()=>{drag=null;outside=false;});
 function showSearch(value){if(value)searchUI?.open();else searchUI?.close();}
 const indexButton=document.querySelector('.mobile-index-toggle');
 const index=document.querySelector('.reader-index');
 const indexHome=index.parentElement;
 const indexPanel=document.createElement('dialog');
 indexPanel.id='reader-index-panel';indexPanel.className='reader-index-panel';
 indexPanel.setAttribute('aria-labelledby','reader-index-title');
 indexPanel.innerHTML=`<div class="index-panel-heading"><h2 id="reader-index-title">${isSumula?'Índice das súmulas':'Índice da legislação'}</h2><button class="index-panel-close" aria-label="Fechar índice">Fechar</button></div><div class="index-panel-body"></div>`;
 reading.append(indexPanel);
 let indexState=null,indexOutside=false,indexDrag=null,indexSwiped=false;
 function closeIndex(restoreFocus=true){
  if(!indexState)return;
  const previous=indexState;indexState=null;
  indexPanel.close();indexHome.append(index);index.open=previous.open;
  document.body.style.cssText=previous.bodyStyle;
  window.scrollTo({left:previous.x,top:previous.y,behavior:'instant'});
  indexButton.setAttribute('aria-expanded','false');indexDrag=null;indexOutside=false;
  if(restoreFocus)indexButton.focus({preventScroll:true});
 }
 function openIndex(){
  if(!mobile.matches||indexPanel.open)return;
  searchUI?.close(false);closeSettings(false);rememberPosition();indexSwiped=false;indexDrag=null;indexOutside=false;
  indexState={x:window.scrollX,y:window.scrollY,bodyStyle:document.body.style.cssText,open:index.open};
  indexPanel.querySelector('.index-panel-body').append(index);index.open=true;
  document.body.style.position='fixed';document.body.style.top=-indexState.y+'px';
  document.body.style.left='0';document.body.style.right='0';
  indexButton.setAttribute('aria-expanded','true');indexPanel.showModal();
  const current=index.querySelector('[aria-current="location"]');
  for(let parent=current?.parentElement;parent&&parent!==index;parent=parent.parentElement){if(parent.tagName==='DETAILS')parent.open=true;}
  if(current){
   const body=indexPanel.querySelector('.index-panel-body');
   body.scrollTop+=current.getBoundingClientRect().top-body.getBoundingClientRect().top-12;
  }
  indexPanel.querySelector('.index-panel-close').focus({preventScroll:true});
 }
 indexButton.onclick=openIndex;
 indexPanel.querySelector('.index-panel-close').onclick=()=>closeIndex();
 indexPanel.addEventListener('cancel',event=>{event.preventDefault();closeIndex();});
 indexPanel.addEventListener('close',()=>{if(!indexPanel.open)closeIndex();});
 indexPanel.addEventListener('keydown',event=>{
  if(event.key!=='Tab')return;
  const targets=[...indexPanel.querySelectorAll('button:not(:disabled),summary')].filter(el=>el.getClientRects().length);
  const destination=event.shiftKey&&document.activeElement===targets[0]?targets.at(-1):
   !event.shiftKey&&document.activeElement===targets.at(-1)?targets[0]:null;
  if(destination){event.preventDefault();destination.focus({preventScroll:true});}
 });
 const outsideIndex=event=>{const rect=indexPanel.getBoundingClientRect();return event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom;};
 indexPanel.addEventListener('pointerdown',event=>{
  indexOutside=outsideIndex(event);indexSwiped=false;
  indexDrag=event.isPrimary&&event.button===0&&!indexOutside?{id:event.pointerId,x:event.clientX,y:event.clientY}:null;
 });
 indexPanel.addEventListener('pointermove',event=>{
  if(!indexDrag||event.pointerId!==indexDrag.id)return;
  const dx=event.clientX-indexDrag.x,dy=Math.abs(event.clientY-indexDrag.y);
  if(dx>12&&dy<dx*0.7)indexPanel.setPointerCapture(event.pointerId);
 });
 indexPanel.addEventListener('pointerup',event=>{
  if(indexOutside&&outsideIndex(event))closeIndex();
  if(indexDrag&&event.pointerId===indexDrag.id){
   const dx=event.clientX-indexDrag.x;
   if(dx>60&&Math.abs(event.clientY-indexDrag.y)<dx*0.7){indexSwiped=true;closeIndex();}
  }
  indexDrag=null;indexOutside=false;
 });
 indexPanel.addEventListener('pointercancel',()=>{indexDrag=null;indexOutside=false;});
 indexPanel.addEventListener('click',event=>{if(indexSwiped){event.preventDefault();event.stopImmediatePropagation();indexSwiped=false;}},true);
 function responsiveControls(){
  closeIndex(false);closeSettings(false);
  if(mobile.matches){indexButton.setAttribute('aria-haspopup','dialog');indexButton.setAttribute('aria-controls',indexPanel.id);}
  else{indexButton.removeAttribute('aria-haspopup');indexButton.setAttribute('aria-controls','reader-index');}
  if(mobile.matches){
   desktopSettingsOpen=settings.open;settings.open=false;
   summary.setAttribute('aria-haspopup','dialog');summary.setAttribute('aria-controls','reading-sheet');
   summary.setAttribute('aria-expanded','false');
   controls.append(focusButton);
  }else{
   summary.removeAttribute('aria-haspopup');summary.removeAttribute('aria-controls');summary.removeAttribute('aria-expanded');
   settings.open=desktopSettingsOpen;controls.append(focusButton);
  }
  updateReadingOffset();
 }
 sheet.id='reading-sheet';responsiveControls();mobile.addEventListener('change',responsiveControls);
 const cleanupControls=state.cleanupReader;
 state.cleanupReader=()=>{closeIndex(false);closeSettings(false);mobile.removeEventListener('change',responsiveControls);cleanupControls();};
 function setFocus(value){
  const line=Math.min(window.innerHeight*0.45,300);
  const anchor=[...document.querySelectorAll('#articles .article')].find(el=>{const rect=el.getBoundingClientRect();return rect.top<=line&&rect.bottom>line;});
  const top=anchor?.getBoundingClientRect().top;
  focusMode=value;document.body.classList.toggle('reading-focus',value);
  focusButton.setAttribute('aria-pressed',String(value));focusButton.textContent=value?'Sair do foco':'Foco';
  focusButton.setAttribute('aria-label',value?'Sair do modo de foco':'Ativar modo de foco');
  if(anchor)window.scrollBy({top:anchor.getBoundingClientRect().top-top,behavior:'instant'});
  else focusButton.scrollIntoView({block:'nearest'});
 }
 focusButton.onclick=()=>setFocus(!focusMode);
 const onEscape=e=>{if(sheet.open||indexPanel.open||searchUI?.isOpen||legislativeHistory.isOpen)return;if(e.key==='Escape'&&focusMode&&!document.querySelector('#copy-dialog').open){setFocus(false);focusButton.focus();}};
 const onSearchShortcut=event=>{
  if(mobile.matches&&!sheet.open&&!indexPanel.open&&!searchUI?.isOpen&&!legislativeHistory.isOpen&&event.key==='/'&&!['INPUT','TEXTAREA','SELECT'].includes(document.activeElement.tagName)){
   event.preventDefault();event.stopImmediatePropagation();showSearch(true);
  }
 };
 document.addEventListener('keydown',onSearchShortcut,true);
 document.addEventListener('keydown',onEscape);
 const legislativeHistory=setupLegislativeHistory({reading,code,afterRender:context.amendmentNotes?((body,id)=>context.amendmentNotes.decorate(body,id,context.amendmentNotes.records,{historical:true})):undefined,beforeOpen:()=>{searchUI?.close(false);closeIndex(false);closeSettings(false);rememberPosition();}});
 const cleanupLegislative=state.cleanupReader;state.cleanupReader=()=>{legislativeHistory.cleanup();cleanupLegislative();};
 const previousCleanup=state.cleanupReader;state.cleanupReader=()=>{document.removeEventListener('keydown',onSearchShortcut,true);document.removeEventListener('keydown',onEscape);previousCleanup();};
 applyPreferences();
 const {sectionMap,trees,bySection}=readerModel(code);
 let expanded=new Set(),indexInitialized=false,indexMarkupKey=null,selectionCache=null,expandedNotes=new Set(),editingNotes=new Map(),pendingAnchors=new Map(),hoveredNote=null,activeSelection=null;
 const selectionToolbar=code.kind==='amendment'?null:document.createElement('div');
 if(selectionToolbar){
  selectionToolbar.id='selection-toolbar';
  selectionToolbar.className='selection-toolbar';
  selectionToolbar.setAttribute('role','toolbar');
  selectionToolbar.setAttribute('aria-label','Ações sobre o texto selecionado');
  selectionToolbar.hidden=true;
  selectionToolbar.innerHTML='<button type="button" data-sel-action="bold" aria-label="Aplicar ou remover negrito"><strong>B</strong><span>Negrito</span></button><button type="button" data-sel-action="highlight" aria-label="Aplicar ou remover marca-texto"><span class="sel-swatch" aria-hidden="true"></span><span>Marcar</span></button><button type="button" data-sel-action="note" aria-label="Criar anotação sobre a seleção"><span aria-hidden="true">✎</span><span>Anotar</span></button><button type="button" data-sel-action="clear" aria-label="Limpar formatação da seleção" hidden>Limpar</button>';
  reading.append(selectionToolbar);
 }
 function hideSelectionToolbar(){
  activeSelection=null;
  if(selectionToolbar)selectionToolbar.hidden=true;
 }
 function positionSelectionToolbar(rect){
  if(!selectionToolbar||!rect)return;
  selectionToolbar.hidden=false;
  const tb=selectionToolbar.getBoundingClientRect();
  const left=Math.max(8,Math.min(window.innerWidth-tb.width-8,rect.left+(rect.width-tb.width)/2));
  const top=rect.top-tb.height-10>=8?rect.top-tb.height-10:Math.min(window.innerHeight-tb.height-8,rect.bottom+10);
  selectionToolbar.style.left=`${Math.round(left)}px`;
  selectionToolbar.style.top=`${Math.round(top)}px`;
 }
 function refreshSelectionToolbar(){
  if(!selectionToolbar||!active)return;
  const root=document.querySelector('#articles');
  const captured=root?captureSelectionAnchor(root):null;
  if(!captured||!captured.rect||(captured.rect.width===0&&captured.rect.height===0)){hideSelectionToolbar();return;}
  activeSelection=captured;
  const key=code.id+'/'+captured.articleId;
  const existing=getArticleMarks(state.marks,key);
  const hasBold=existing.some(m=>m.style==='bold'&&m.pIndex===captured.pIndex&&m.start<=captured.start&&m.end>=captured.end);
  const hasHighlight=existing.some(m=>m.style==='highlight'&&m.pIndex===captured.pIndex&&m.start<=captured.start&&m.end>=captured.end);
  const hasAnyOverlap=existing.some(m=>m.pIndex===captured.pIndex&&m.start<captured.end&&m.end>captured.start);
  const boldBtn=selectionToolbar.querySelector('[data-sel-action="bold"]');
  const hlBtn=selectionToolbar.querySelector('[data-sel-action="highlight"]');
  const clearBtn=selectionToolbar.querySelector('[data-sel-action="clear"]');
  boldBtn.classList.toggle('active',hasBold);boldBtn.setAttribute('aria-pressed',String(hasBold));
  hlBtn.classList.toggle('active',hasHighlight);hlBtn.setAttribute('aria-pressed',String(hasHighlight));
  clearBtn.hidden=!hasAnyOverlap;
  positionSelectionToolbar(captured.rect);
 }
 let selectionTimer=null;
 const scheduleSelectionCheck=()=>{
  const sel=window.getSelection();
  if(!sel||sel.isCollapsed){clearTimeout(selectionTimer);if(selectionToolbar&&!selectionToolbar.hidden)hideSelectionToolbar();return;}
  clearTimeout(selectionTimer);selectionTimer=setTimeout(refreshSelectionToolbar,40);
 };
 const onSelectionMouseDown=event=>{if(selectionToolbar&&!selectionToolbar.hidden&&!selectionToolbar.contains(event.target))hideSelectionToolbar();};
 const onSelectionKey=event=>{if(event.key==='Escape'&&selectionToolbar&&!selectionToolbar.hidden)hideSelectionToolbar();else scheduleSelectionCheck();};
 if(selectionToolbar){
  selectionToolbar.addEventListener('mousedown',event=>event.preventDefault());
  selectionToolbar.querySelectorAll('[data-sel-action]').forEach(btn=>btn.onclick=()=>{
   if(!activeSelection)return;
   const sel=activeSelection,key=code.id+'/'+sel.articleId,action=btn.dataset.selAction;
   if(action==='bold'||action==='highlight'){
    const res=toggleMark(state.marks||{},key,{style:action,pIndex:sel.pIndex,start:sel.start,end:sel.end,quote:sel.quote});
    state.marks=res.marks;
    const ok=storageWrite('lexa-marks',state.marks);
    window.getSelection()?.removeAllRanges();hideSelectionToolbar();
    toast(ok?(res.active?(action==='bold'?'Negrito aplicado':'Marca-texto aplicado'):'Marcação removida'):'Marcação temporária: armazenamento indisponível');
    redrawArticle(sel.articleId);return;
   }
   if(action==='clear'){
    state.marks=clearMarksInRange(state.marks||{},key,{pIndex:sel.pIndex,start:sel.start,end:sel.end});
    const ok=storageWrite('lexa-marks',state.marks);
    window.getSelection()?.removeAllRanges();hideSelectionToolbar();
    toast(ok?'Formatação removida':'Remoção temporária: armazenamento indisponível');
    redrawArticle(sel.articleId);return;
   }
   if(action==='note'){
    pendingAnchors.set(sel.articleId,{pIndex:sel.pIndex,start:sel.start,end:sel.end,quote:sel.quote});
    editingNotes.set(sel.articleId,'new');
    window.getSelection()?.removeAllRanges();hideSelectionToolbar();
    redrawArticle(sel.articleId);
    document.querySelector(`[data-note-input="${sel.articleId}"]`)?.focus();
   }
  });
  document.addEventListener('mouseup',scheduleSelectionCheck);
  document.addEventListener('keyup',onSelectionKey);
  document.addEventListener('selectionchange',scheduleSelectionCheck);
  document.addEventListener('mousedown',onSelectionMouseDown);
  window.addEventListener('scroll',hideSelectionToolbar,{passive:true});
   const cleanupSelection=state.cleanupReader;
   state.cleanupReader=()=>{
   clearTimeout(selectionTimer);
   document.removeEventListener('mouseup',scheduleSelectionCheck);
   document.removeEventListener('keyup',onSelectionKey);
   document.removeEventListener('selectionchange',scheduleSelectionCheck);
   document.removeEventListener('mousedown',onSelectionMouseDown);
   window.removeEventListener('scroll',hideSelectionToolbar);
   cleanupSelection();
  };
 }
 const splitReader=code.kind==='amendment'?null:setupSplitReader({root:reading,currentCode:code,loadIndexes:context.loadIndexes,toast});
 if(splitReader){
  const splitButton=document.createElement('button');
  splitButton.type='button';splitButton.id='split-toggle';splitButton.className='split-toggle-btn';
  splitButton.setAttribute('aria-pressed','false');splitButton.setAttribute('aria-controls','split-reader-pane');
  splitButton.textContent='Comparar';
  splitButton.onclick=()=>splitReader.toggleEmpty();
  splitReader.onChange(open=>{splitButton.setAttribute('aria-pressed',String(open));splitButton.classList.toggle('active',open);});
  controls.append(splitButton);
  const cleanupSplit=state.cleanupReader;
  state.cleanupReader=()=>{splitReader.cleanup();cleanupSplit();};
 }
 const cleanupRefPreview=code.kind==='amendment'?()=>{}:setupReferencePreview({root:reading,loadIndexes:context.loadIndexes,onOpenSide:splitReader?((cId,aId)=>splitReader.openRef(cId,aId)):null});
 const cleanupBeforeRefPreview=state.cleanupReader;
 state.cleanupReader=()=>{cleanupRefPreview();cleanupBeforeRefPreview();};
 function syncArticleHighlights(articleId){
  const articleEl=document.getElementById('art-'+articleId);
  if(!articleEl)return;
  const activeIds=new Set();
  for(const token of expandedNotes){
   if(token.startsWith(articleId+':'))activeIds.add(token.slice(articleId.length+1));
  }
  if(hoveredNote&&hoveredNote.articleId===articleId)activeIds.add(hoveredNote.noteId);
  highlightLinkedNotes(articleEl,activeIds);
 }
 function selectedArticles(){
  if(selectionCache&&selectionCache.query===query&&selectionCache.scope===scope&&selectionCache.sectionId===sectionId&&selectionCache.onlySaved===onlySaved&&selectionCache.saved===state.saved)return selectionCache.articles;
  const articles=articlesFor({query,scope,sectionId,onlySaved});
  selectionCache={query,scope,sectionId,onlySaved,saved:state.saved,articles};return articles;
 }
 function searchSelection(value,selection){
  const next={...selection,query:value},ref=parseReference(value);
  if(ref&&(!ref.codeId||ref.codeId===code.id)){if(ref.scope)next.scope=ref.scope;next.sectionId=null;}
  return next;
 }
 function articlesFor({query,scope,sectionId,onlySaved}){
  const ids=sectionId?.startsWith('branch:')?trees.get(scope).nodes.get(sectionId.slice(7))?.sectionIds:null;
  return searchArticles(code,query,scope).filter(a=>(!sectionId||(ids?ids.includes(a.sectionId):a.sectionId===sectionId))&&(!onlySaved||state.saved.includes(code.id+'/'+a.id)));
 }
 let lastLocationSectionId=null;
 function updateLocation(id){
  if(!id||id===lastLocationSectionId)return;
  const section=sectionMap.get(id);if(!section)return;
  lastLocationSectionId=id;
  const locationLabel=document.querySelector('#reading-location');
  locationLabel.textContent=sectionPath(section).slice(-2).join(' › ');locationLabel.title=section.title;
  document.querySelectorAll('#index-list [data-section]').forEach(button=>{
   if(button.dataset.section===id)button.setAttribute('aria-current','location');else button.removeAttribute('aria-current');
  });
 }
 function drawIndex(currentSection){
  const key=JSON.stringify([scope,sectionId,query]);
  if(indexInitialized&&!query&&!sectionId&&indexMarkupKey===key){
   if(currentSection)updateLocation(currentSection);else{lastLocationSectionId=null;document.querySelectorAll('#index-list [aria-current]').forEach(button=>button.removeAttribute('aria-current'));}
   return;
  }
  indexMarkupKey=key;
  lastLocationSectionId=null;
  const tree=trees.get(scope);
  if(!indexInitialized||query||sectionId){for(const node of tree.nodes.values())if(node.sectionIds.includes(currentSection))expanded.add(node.id);indexInitialized=true;}
  const range=entries=>{const first=entries[0],last=entries.at(-1);return first?`${articleLabel(first)}${entries.length>1?' – '+articleLabel(last):''}`:'';};
  const render=node=>{
   const title=escape(node.label);
   const renderSection=id=>`<button class="index-entry ${sectionId===id?'selected':''}" data-section="${id}"><span>${node.children.length?'Ler os artigos desta divisão':title}</span>${code.kind==='amendment'?'':`<small>${escape(range(bySection.get(id)||[]))}</small>`}</button>`;
   const body=node.items.map(item=>item.kind==='section'?renderSection(item.id):render(item.node)).join('');
   if(!node.children.length)return body;
   return `<details class="index-branch" data-node="${node.id}" ${expanded.has(node.id)?'open':''}><summary>${title}<small>${escape(range(node.articles))}</small></summary><div class="index-children"><button class="index-all ${sectionId==='branch:'+node.id?'selected':''}" data-branch="${node.id}" aria-pressed="${sectionId==='branch:'+node.id}">Ler esta divisão · ${node.articles.length} entradas</button>${body}</div></details>`;
  };
  document.querySelector('#index-list').innerHTML=tree.roots.map(render).join('');
  document.querySelectorAll('#index-list [data-node]').forEach(details=>details.addEventListener('toggle',()=>{if(details.open)expanded.add(details.dataset.node);else expanded.delete(details.dataset.node);}));
  document.querySelectorAll('#index-list [data-section],#index-list [data-branch]').forEach(button=>button.onclick=event=>{
   sectionId=button.dataset.branch?'branch:'+button.dataset.branch:button.dataset.section;
   query='';input.value='';page=0;closeIndex(false);draw();if(window.innerWidth<=700)index.open=false;scrollReading(event.detail===0);
  });
  updateLocation(currentSection);
 }
 function scrollReading(focusContent=false,articleId=null){
  requestAnimationFrame(()=>{
   if(!active)return;
   updateReadingOffset();
   const first=articleId?document.getElementById('art-'+articleId):document.querySelector('#articles .article, #articles .empty');if(!first)return;
   const match=articleId?first.querySelector('mark')?.closest('.legal-unit,p,h3,h4'):null;
   const link=match||first.querySelector('.article-heading>a, h3');
   const offset=Math.ceil(controls.getBoundingClientRect().height)+24;
   // Keep as much legislative context as fits, while showing the first article.
   // A sticky toolbar is not a document-position target for a new content page.
   const headings=[...(first.previousElementSibling?.querySelectorAll('.legal-heading')||[])];
   const paragraph=first.querySelector('.legal-unit');
   const end=paragraph?paragraph.getBoundingClientRect().top+parseFloat(getComputedStyle(paragraph).lineHeight):link.getBoundingClientRect().bottom;
   const destination=match||headings.find(heading=>end-heading.getBoundingClientRect().top<=window.innerHeight-offset-24)||first;
   const top=window.scrollY+destination.getBoundingClientRect().top-offset;
   if(first.matches('.article')){
    storageWrite('lexa-last-reading',{codeId:code.id,articleId:first.id.slice(4)});
    updateLocation(first.dataset.sectionId);
   }
   if(focusContent){if(link.tagName!=='A')link.tabIndex=-1;link.focus({preventScroll:true});}
   window.scrollTo({top:Math.max(0,top),behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
  });
 }
 const articlesRoot=document.querySelector('#articles');
 let visibleById=new Map(),lastSearchNotes=false,lastSearchTerms=null;
 function renderArticleCard(a,searchNotes,searchTerms=null){
  const displayed=isSumula||code.kind==='amendment'?a:legislativeHistory.readingArticle(a);
  const hasDeleted=displayed.paragraphs.some(p=>p.runs.some(r=>r.deleted));
  const noteKey=code.id+'/'+a.id;
  const articleNotes=code.kind==='amendment'?[]:getArticleNotes(state.notes,noteKey);
  const editMode=code.kind==='amendment'?null:(editingNotes.get(a.id)||null);
  const editingItem=editMode&&editMode!=='new'?articleNotes.find(n=>n.id===editMode)||null:null;
  const noteButton=code.kind==='amendment'?'':`<button type="button" class="article-note-toggle${articleNotes.length?' has-note':''}" data-note-new="${a.id}" aria-expanded="${editMode==='new'}" aria-label="Adicionar anotação pessoal: ${articleLabel(a)}${articleNotes.length?` (${articleNotes.length} salva${articleNotes.length>1?'s':''})`:''}"><span aria-hidden="true">✎</span>${articleNotes.length?`<span class="article-note-count">${articleNotes.length}</span>`:''}</button>`;
  const balloonsMarkup=articleNotes.length?`<div class="article-note-balloons" role="group" aria-label="Anotações pessoais de ${articleLabel(a)}">${articleNotes.map(n=>{
   const isExpanded=expandedNotes.has(`${a.id}:${n.id}`)&&editMode!==n.id;
   const stamp=formatNoteDateTime(n.updatedAt||n.createdAt);
   const displayTitle=n.title.startsWith('Anotação Pessoal - ')?'Anotação Pessoal':n.title;
   return `<button type="button" class="article-note-balloon${isExpanded?' active':''}" data-note-balloon="${a.id}" data-note-id="${escape(n.id)}" aria-expanded="${isExpanded}"><span class="balloon-title">${escape(displayTitle)}</span>${stamp?`<span class="balloon-date">- ${escape(stamp)}</span>`:''}<span class="balloon-caret" aria-hidden="true">${isExpanded?'▴':'▾'}</span></button>`;
  }).join('')}<button type="button" class="article-note-add-chip" data-note-new="${a.id}">+ Nova anotação</button></div>`:'';
  const expandedMarkup=articleNotes.filter(n=>expandedNotes.has(`${a.id}:${n.id}`)&&editMode!==n.id).map(n=>{
   const stamp=formatNoteDateTime(n.updatedAt||n.createdAt);
   const displayTitle=n.title.startsWith('Anotação Pessoal - ')?'Anotação Pessoal':n.title;
   const quoteMarkup=n.anchor?.quote?`<blockquote class="article-note-quote">“${escape(n.anchor.quote.slice(0,220))}${n.anchor.quote.length>220?'…':''}”</blockquote>`:'';
   const tagsMarkup=n.tags?.length?`<div class="note-tags-row">${n.tags.map(t=>`<span class="note-tag-pill">#${escape(t)}</span>`).join('')}</div>`:'';
   return `<section class="article-note-box" data-note-box="${a.id}" data-note-id="${escape(n.id)}" aria-label="${escape(displayTitle)}"><div class="article-note-head"><div><strong class="article-note-title">${escape(displayTitle)}</strong>${stamp?`<span class="article-note-date"> - ${escape(stamp)}</span>`:''}</div><div class="article-note-inline-actions"><button type="button" data-note-edit="${a.id}" data-note-id="${escape(n.id)}">Editar</button><button type="button" data-note-delete="${a.id}" data-note-id="${escape(n.id)}">Excluir</button><button type="button" data-note-collapse="${a.id}" data-note-id="${escape(n.id)}">Recolher</button></div></div>${tagsMarkup}${quoteMarkup}<p class="article-note-text">${renderNoteTextWithRefs(n.text)}</p></section>`;
  }).join('');
  const editorAnchor=editMode==='new'?pendingAnchors.get(a.id):editingItem?.anchor;
  const editorQuoteMarkup=editorAnchor?.quote?`<div class="article-note-anchor-preview"><span>Trecho selecionado: “${escape(editorAnchor.quote.slice(0,180))}${editorAnchor.quote.length>180?'…':''}”</span>${editMode==='new'?`<button type="button" data-note-clear-anchor="${a.id}">Remover vínculo</button>`:''}</div>`:'';
  const existingAllTags=editMode?collectAllTags(state.entryTags,state.notes,state.saved).slice(0,10):[];
  const tagSuggestionsMarkup=existingAllTags.length?`<div class="note-tag-suggestions" aria-label="Tags já usadas">${existingAllTags.map(item=>`<button type="button" class="note-tag-suggest" data-suggest-tag="${escape(item.tag)}" data-suggest-target="${a.id}">#${escape(item.tag)}</button>`).join('')}</div>`:'';
  const editorMarkup=editMode?`<section class="article-note-box editing" data-note-editor="${a.id}" aria-label="${editingItem?'Editar anotação pessoal':'Nova anotação pessoal'} de ${articleLabel(a)}"><div class="article-note-head"><span class="article-note-label">${editingItem?'Editar anotação pessoal':'Nova anotação pessoal'}</span><span class="article-note-privacy">Salva apenas neste navegador</span></div>${editorQuoteMarkup}<label class="article-note-field-label" for="note-title-${a.id}">Título (opcional)</label><input id="note-title-${a.id}" type="text" class="article-note-title-input" data-note-title="${a.id}" maxlength="120" placeholder="${escape(defaultNoteTitle())}" value="${escape(editingItem?.title||'')}"><label class="article-note-field-label" for="note-tags-${a.id}">Tags (opcional)</label><input id="note-tags-${a.id}" type="text" class="article-note-title-input" data-note-tags="${a.id}" maxlength="200" placeholder="Ex.: OAB, Prazos, Prova Civil (separe por vírgula)" value="${escape((editingItem?.tags||[]).join(', '))}">${tagSuggestionsMarkup}<label class="article-note-field-label" for="note-input-${a.id}">Anotação</label><textarea id="note-input-${a.id}" class="article-note-input" data-note-input="${a.id}" rows="3" maxlength="20000" placeholder="Escreva sua anotação de estudo, resumo ou observação…">${escape(editingItem?.text||'')}</textarea><div class="article-note-actions"><button type="button" class="note-save-btn" data-note-save="${a.id}">Salvar anotação</button><button type="button" class="note-cancel-btn" data-note-cancel="${a.id}">Cancelar</button>${editingItem?`<button type="button" class="note-delete-btn" data-note-delete="${a.id}" data-note-id="${escape(editingItem.id)}">Excluir</button>`:''}</div></section>`:'';
  const noteBox=code.kind==='amendment'||(!articleNotes.length&&!editMode)?'':`<div class="article-notes-area" data-notes-area="${a.id}">${balloonsMarkup}${expandedMarkup}${editorMarkup}</div>`;
  const firstText=(displayed.paragraphs[0]?.runs||[]).filter(r=>!r.deleted).map(r=>r.text).join('').trim();
  const redundantHeading=!isSumula&&code.kind!=='amendment'&&!a.rangeEnd&&a.scope!=='adct'&&/^Art\.?\s+\d/i.test(firstText);
  const headingLink=redundantHeading
   ?`<a class="article-permalink" href="${codeHref(code,a.id)}" aria-label="${articleLabel(a)}"></a>`
   :`<a href="${codeHref(code,a.id)}">${articleLabel(a)}</a>`;
  const isSaved=state.saved.includes(noteKey);
  return `<article id="art-${a.id}" data-section-id="${a.sectionId}" class="article ${target?.id===a.id?'focused-article':''}"><div class="article-heading">${headingLink}<div><button data-save="${a.id}" aria-label="${isSaved?'Remover dos favoritos:':'Adicionar aos favoritos:'} ${articleLabel(a)}" aria-pressed="${isSaved}">${isSaved?'★':'☆'}</button>${noteButton}<details class="article-copy"><summary aria-label="Opções de cópia de ${articleLabel(a)}">Copiar <span aria-hidden="true">⌄</span></summary><div class="copy-menu"><button data-copy-text="${a.id}">${isSumula?'Enunciado e referência':'Texto e referência'}</button><button data-copy="${a.id}">Copiar link</button></div></details></div></div>${a.status==='cancelled'?`<p class="sumula-status">${escape(articleStatusLabel(a))} — conforme indicado ${(source.kind==='official_stf'||['csv','rtf'].includes(source.sourceFormat))?'na fonte consultada':'no PDF'}</p>`:a.status==='pending'?`<p class="sumula-status">Pendente de publicação — conforme indicado ${source.kind==='official_stf'?'na fonte consultada':'no PDF'}</p>`:a.status==='suspended'?'<p class="sumula-status">Suspensa — conforme indicado na fonte consultada</p>':''}${a.title?`<h3 class="article-title">${highlight(a.title,query,searchTerms)}</h3>`:''}${articleReview(a)}${hasDeleted&&code.kind!=='amendment'?'<p class="deleted-note">Trechos riscados da fonte ainda não associados com segurança a Redações anteriores permanecem visíveis para conferência.</p>':''}${context.renderParagraphs?context.renderParagraphs(displayed.paragraphs,query):displayed.paragraphs.map((p,index)=>`<p data-p-index="${index}" ${p.sourceBlock!=null?'data-source-block="'+p.sourceBlock+'"':''} class="legal-unit ${p.documentaryKind?.includes('citado')?'ec-citation ':''}unit-${unitKind(p,index)}${p.runs.every(r=>r.deleted||!r.text.trim())?' deleted-paragraph':''}">${p.runs.map(r=>r.deleted?`<del>${highlight(r.text,query,searchTerms)}</del>`:highlight(r.text,query,searchTerms)).join('')}</p>`).join('')}${a.notes?.length?`<details class="sumula-notes" ${searchNotes&&a.notes.some(p=>{const text=normalize(p.runs.map(r=>r.text).join(''));return searchTerms?searchTerms.some(term=>text.includes(term)):text.includes(normalize(query));})?'open':''}><summary>Precedentes, jurisprudência e observações</summary><div>${a.notes.map(p=>`<${p.heading?'h4':'p'}>${p.runs.map(r=>highlight(r.text,query,searchTerms)).join('')}</${p.heading?'h4':'p'}>`).join('')}</div></details>`:''}${isSumula||!legislativeHistory.hasRecords(a.id)?'':`<button type="button" class="article-legislative-history" data-legislative-history="${escape(a.id)}" aria-haspopup="dialog" aria-controls="legislative-history-panel" aria-expanded="false">Redações anteriores</button>`}${noteBox}<div class="article-source">${articleSource(a)}${a.url?` · <a href="${escape(a.url)}" target="_blank" rel="noopener noreferrer">Página desta súmula no STF ↗</a>`:''}${a.rangeEnd?' · revogação agrupada no documento':''}${historyArticleIds.has(noteKey)?` · <a href="#/atualizacoes?codigo=${escape(code.id)}&artigo=${a.id}">${isSumula?'Ver alterações desta súmula':'Ver alterações deste artigo'} →</a>`:''} · <a class="article-feedback" href="${escape(feedbackHref(code,a.id))}" target="_blank" rel="noopener noreferrer" aria-label="${isSumula?'Informar problema nesta súmula':'Informar problema neste artigo'} (abre formulário em nova aba)">${isSumula?'Informar problema nesta súmula':'Informar problema neste artigo'}</a></div></article>`;
 }
 function decorateArticleElement(a,articleEl){
  if(!articleEl)return;
  if(code.id==='cf'&&context.amendmentNotes){
   for(const p of articleEl.querySelectorAll('[data-source-block]'))context.amendmentNotes.decorate(p,a.id,context.amendmentNotes.records.filter(x=>x.block===Number(p.dataset.sourceBlock)));
  }
  if(code.kind!=='amendment'){
   const key=code.id+'/'+a.id;
   decorateArticleMarks(articleEl,getArticleMarks(state.marks,key),getArticleNotes(state.notes,key));
   syncArticleHighlights(a.id);
  }
 }
 function redrawArticle(articleId){
  const a=visibleById.get(articleId),oldEl=document.getElementById('art-'+articleId);
  if(!a||!oldEl){draw();return;}
  const tpl=document.createElement('template');
  tpl.innerHTML=renderArticleCard(a,lastSearchNotes,lastSearchTerms);
  const nextEl=tpl.content.firstElementChild;
  oldEl.replaceWith(nextEl);
  decorateArticleElement(a,nextEl);
 }
 const saveNoteById=id=>{
  const field=document.querySelector(`[data-note-input="${id}"]`),titleField=document.querySelector(`[data-note-title="${id}"]`),tagsField=document.querySelector(`[data-note-tags="${id}"]`);
  if(!field)return;
  const key=code.id+'/'+id,mode=editingNotes.get(id),text=field.value,title=titleField?.value||'',tags=parseTagsList(tagsField?.value||'');
  if(mode==='new'){
   if(!text.trim()){editingNotes.delete(id);pendingAnchors.delete(id);toast('Anotação vazia descartada');redrawArticle(id);return;}
   const newId=generateNoteId();
   const anchor=pendingAnchors.get(id)||null;
   state.notes=addNote(state.notes||{},key,{title,text,anchor,tags},new Date().toISOString(),newId);
   pendingAnchors.delete(id);
   expandedNotes.add(`${id}:${newId}`);
  }else if(mode){
   state.notes=updateNote(state.notes||{},key,mode,{title,text,tags});
   if(!getArticleNotes(state.notes,key).some(n=>n.id===mode))expandedNotes.delete(`${id}:${mode}`);
  }
  editingNotes.delete(id);
  const ok=storageWrite('lexa-notes',state.notes);
  toast(ok?'Anotação salva neste dispositivo':'Anotação temporária: armazenamento indisponível');
  redrawArticle(id);
  document.querySelector(`[data-note-new="${id}"]`)?.focus({preventScroll:true});
 };
 articlesRoot.addEventListener('click',async event=>{
  const resetBtn=event.target.closest('#reset-search');
  if(resetBtn){query='';sectionId=null;onlySaved=false;input.value='';page=0;draw();return;}
  const markSpan=event.target.closest('.user-mark-note');
  if(markSpan){
   const sel=window.getSelection();
   if(sel&&!sel.isCollapsed)return;
   const articleEl=markSpan.closest('.article'),aId=articleEl?.id?.slice(4);
   const linked=(markSpan.dataset.linkedNotes||'').split(' ').filter(Boolean);
   if(!aId||!linked.length)return;
   const token=`${aId}:${linked[0]}`;
   if(expandedNotes.has(token))expandedNotes.delete(token);else expandedNotes.add(token);
   redrawArticle(aId);return;
  }
  const saveBtn=event.target.closest('[data-save]');
  if(saveBtn){
   const id=saveBtn.dataset.save,key=code.id+'/'+id;
   state.saved=state.saved.includes(key)?state.saved.filter(x=>x!==key):[...state.saved,key];
   try{localStorage.setItem('lexa-saved',JSON.stringify(state.saved));toast(state.saved.includes(key)?(isSumula?'Súmula salva neste dispositivo':'Artigo salvo neste dispositivo'):'Marcação removida');}catch{toast('Marcação temporária: armazenamento indisponível');}
   if(onlySaved)draw();else redrawArticle(id);
   return;
  }
  const noteNewBtn=event.target.closest('[data-note-new]');
  if(noteNewBtn){
   const id=noteNewBtn.dataset.noteNew;
   if(editingNotes.get(id)==='new'){editingNotes.delete(id);pendingAnchors.delete(id);}
   else{pendingAnchors.delete(id);editingNotes.set(id,'new');}
   redrawArticle(id);
   if(editingNotes.get(id)==='new')document.querySelector(`[data-note-input="${id}"]`)?.focus();
   return;
  }
  const clearAnchorBtn=event.target.closest('[data-note-clear-anchor]');
  if(clearAnchorBtn){pendingAnchors.delete(clearAnchorBtn.dataset.noteClearAnchor);redrawArticle(clearAnchorBtn.dataset.noteClearAnchor);return;}
  const balloonBtn=event.target.closest('[data-note-balloon],[data-note-collapse]');
  if(balloonBtn){
   const id=balloonBtn.dataset.noteBalloon||balloonBtn.dataset.noteCollapse,noteId=balloonBtn.dataset.noteId,token=`${id}:${noteId}`;
   if(expandedNotes.has(token)){expandedNotes.delete(token);if(hoveredNote?.articleId===id&&hoveredNote?.noteId===noteId)hoveredNote=null;}
   else expandedNotes.add(token);
   redrawArticle(id);
   document.querySelector(`[data-note-balloon="${id}"][data-note-id="${CSS.escape(noteId)}"]`)?.focus({preventScroll:true});
   return;
  }
  const editBtn=event.target.closest('[data-note-edit]');
  if(editBtn){
   const id=editBtn.dataset.noteEdit,noteId=editBtn.dataset.noteId;
   editingNotes.set(id,noteId);expandedNotes.add(`${id}:${noteId}`);
   redrawArticle(id);document.querySelector(`[data-note-input="${id}"]`)?.focus();return;
  }
  const cancelBtn=event.target.closest('[data-note-cancel]');
  if(cancelBtn){
   const id=cancelBtn.dataset.noteCancel;
   editingNotes.delete(id);pendingAnchors.delete(id);
   redrawArticle(id);document.querySelector(`[data-note-new="${id}"]`)?.focus({preventScroll:true});return;
  }
  const suggestBtn=event.target.closest('[data-suggest-tag]');
  if(suggestBtn){
   const targetId=suggestBtn.dataset.suggestTarget,tag=suggestBtn.dataset.suggestTag;
   const inputEl=document.querySelector(`[data-note-tags="${targetId}"]`);
   if(!inputEl)return;
   const current=parseTagsList(inputEl.value),k=tagKey(tag);
   const next=current.some(t=>tagKey(t)===k)?current.filter(t=>tagKey(t)!==k):[...current,tag];
   inputEl.value=next.join(', ');inputEl.focus();return;
  }
  const noteSaveBtn=event.target.closest('[data-note-save]');
  if(noteSaveBtn){saveNoteById(noteSaveBtn.dataset.noteSave);return;}
  const deleteBtn=event.target.closest('[data-note-delete]');
  if(deleteBtn){
   const id=deleteBtn.dataset.noteDelete,noteId=deleteBtn.dataset.noteId,key=code.id+'/'+id;
   state.notes=deleteNote(state.notes||{},key,noteId);
   expandedNotes.delete(`${id}:${noteId}`);
   if(editingNotes.get(id)===noteId)editingNotes.delete(id);
   const ok=storageWrite('lexa-notes',state.notes);
   toast(ok?'Anotação removida':'Remoção temporária: armazenamento indisponível');
   redrawArticle(id);document.querySelector(`[data-note-new="${id}"]`)?.focus({preventScroll:true});return;
  }
  const copyBtn=event.target.closest('[data-copy],[data-copy-text]');
  if(copyBtn){
   const id=copyBtn.dataset.copyText||copyBtn.dataset.copy;
   const article=articleById(code,id),link=location.href.split('#')[0]+codeHref(code,id);
   const text=copyBtn.dataset.copyText?articleCopyText(code,isSumula||code.kind==='amendment'?article:legislativeHistory.readingArticle(article),link):link;
   await copyContent(text,copyBtn,copyBtn.dataset.copyText?'Texto e referência copiados':isSumula?'Link da súmula copiado':'Link do artigo copiado');
  }
 });
 articlesRoot.addEventListener('mouseover',event=>{
  const el=event.target.closest('[data-note-balloon],[data-note-box]');
  if(!el)return;
  const id=el.dataset.noteBalloon||el.dataset.noteBox,noteId=el.dataset.noteId;
  if(!id||!noteId||(hoveredNote?.articleId===id&&hoveredNote?.noteId===noteId))return;
  hoveredNote={articleId:id,noteId};syncArticleHighlights(id);
 });
 articlesRoot.addEventListener('mouseout',event=>{
  const el=event.target.closest('[data-note-balloon],[data-note-box]');
  if(!el||el.contains(event.relatedTarget))return;
  const id=el.dataset.noteBalloon||el.dataset.noteBox,noteId=el.dataset.noteId;
  if(hoveredNote?.articleId===id&&hoveredNote?.noteId===noteId){hoveredNote=null;syncArticleHighlights(id);}
 });
 articlesRoot.addEventListener('focusin',event=>{
  const el=event.target.closest('[data-note-balloon],[data-note-box]');
  if(!el||!el.matches(':focus-visible'))return;
  const id=el.dataset.noteBalloon||el.dataset.noteBox,noteId=el.dataset.noteId;
  if(!id||!noteId)return;
  hoveredNote={articleId:id,noteId};syncArticleHighlights(id);
 });
 articlesRoot.addEventListener('focusout',event=>{
  const el=event.target.closest('[data-note-balloon],[data-note-box]');
  if(!el||el.contains(event.relatedTarget))return;
  const id=el.dataset.noteBalloon||el.dataset.noteBox,noteId=el.dataset.noteId;
  if(hoveredNote?.articleId===id&&hoveredNote?.noteId===noteId){hoveredNote=null;syncArticleHighlights(id);}
 });
 articlesRoot.addEventListener('keydown',event=>{
  if(!(event.ctrlKey||event.metaKey)||event.key!=='Enter')return;
  const field=event.target.closest('[data-note-input],[data-note-title],[data-note-tags]');
  if(!field)return;
  event.preventDefault();saveNoteById(field.dataset.noteInput||field.dataset.noteTitle||field.dataset.noteTags);
 });
 articlesRoot.addEventListener('toggle',event=>{
  const menu=event.target;
  if(menu?.classList?.contains('article-copy')&&menu.open){
   articlesRoot.querySelectorAll('.article-copy[open]').forEach(other=>{if(other!==menu)other.open=false;});
  }
 },true);
 function draw(){
  const list=selectedArticles();
  const otherReference=!list.length?searchLibraryReferences(query)?.find(result=>result.code.id!==code.id):null;
  const searchNotes=query.trim()&&!/^(?:(?:sv|sumula(?: vinculante)?)\s*(?:n[º°o.]?\s*)?)?\d+\.?$/i.test(normalize(query));
  const qNorm=normalize(query.trim());
  const ref=parseReference(qNorm);
  const terms=!ref&&qNorm?[...new Set(qNorm.split(/\s+/).filter(Boolean))]:[];
  const searchTerms=terms.length>=2&&list.length>0&&!list.some(a=>a.searchText.includes(qNorm))?terms:null;
  lastSearchNotes=searchNotes;
  lastSearchTerms=searchTerms;
  const pages=Math.max(1,Math.ceil(list.length/pageSize));page=Math.min(page,pages-1);
  const visible=list.slice(page*pageSize,(page+1)*pageSize);
  visibleById=new Map(visible.map(a=>[a.id,a]));
  document.querySelector('#results-label').textContent=`${number(list.length)} ${list.length===1?'entrada':'entradas'}${query?(list.length===1?' encontrada':' encontradas'):''}`;
  document.querySelector('#saved-filter').setAttribute('aria-pressed',String(onlySaved));
  document.querySelector('#saved-filter').textContent=onlySaved?'Mostrar todos':'Somente favoritos';
  if(code.id==='cf')document.querySelector('#reading-scope').textContent=scope==='adct'?'ADCT':'Constituição Federal';
  if(sourceScope!==scope){
   sourceScope=scope;
   const documentSource=editionSource(source,scope);
   document.querySelector('[data-edition-source]').setAttribute('href',documentSource.url||code.url);
   document.querySelector('[data-edition-source-panel]').innerHTML=sourcePanel(documentSource);
  }
  document.querySelector('#clear-section').hidden=!sectionId;
  document.querySelectorAll('[data-scope]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.scope===scope)));
  document.querySelector('#introduction').innerHTML=code.kind==='amendment'&&!query&&page===0?'<p class="amendment-preamble">'+escape(code.preamble.trim())+'</p>':code.id==='cf'&&scope==='main'&&!query&&!onlySaved&&!sectionId&&page===0?code.introductions.map(intro=>`<details class="preamble"><summary>${escape(intro.title)}</summary><p>${escape(intro.text)}</p></details>`).join(''):'';
  let last=null;
  articlesRoot.innerHTML=visible.map(a=>{
   const heading=last!==a.sectionId?sectionHeadings(sectionMap.get(a.sectionId),sectionMap.get(last)):'';
   last=a.sectionId;
   return heading+renderArticleCard(a,searchNotes,searchTerms);
  }).join('')||`<div class="empty"><h3>${onlySaved?'Nenhum favorito nesta seleção':isSumula?'Nenhuma súmula encontrada':'Nenhum artigo encontrado'}</h3><p>${onlySaved?'Use a estrela ao lado de uma entrada para guardá-la neste navegador.':'Não encontramos entradas para esta busca nesta legislação. Tente outra expressão, limpe os filtros ou confira a parte selecionada.'}</p>${otherReference?`<p><a href="${codeHref(otherReference.code,otherReference.article.id)}">Abrir ${articleLabel(otherReference.article)} · ${escape(otherReference.code.name)} →</a></p>`:''}<button id="reset-search">Limpar filtros</button></div>`;
  document.querySelector('#page-label').textContent=list.length?`${page*pageSize+1}–${Math.min((page+1)*pageSize,list.length)} de ${number(list.length)}`:'Sem resultados';
  document.querySelector('#previous-page').disabled=page===0;
  document.querySelector('#next-page').disabled=page>=pages-1;
  for(const a of visible)decorateArticleElement(a,document.getElementById('art-'+a.id));
  drawIndex(visible[0]?.sectionId);
  requestAnimationFrame(()=>{if(active)rememberPosition();});
 }
 if(target){const index=selectedArticles().findIndex(a=>a.id===target.id);page=Math.max(0,Math.floor(index/pageSize));}
 searchUI=setupReaderSearch({reading,field:document.querySelector('.reader-search-field'),input,trigger:searchButton,mobile,code,pageSize,
  getSelection:()=>({query,scope,sectionId,onlySaved}),
  beforeOpen:()=>{closeIndex(false);closeSettings(false);rememberPosition();},
  search:(value,selection)=>articlesFor(searchSelection(value,selection)),
  alternative:value=>searchLibraryReferences(value)?.find(result=>result.code.id!==code.id),
  desktopInput:value=>{({query,scope,sectionId,onlySaved}=searchSelection(value,{scope,sectionId,onlySaved}));page=0;draw();},
  select:(article,value,selection)=>{
   ({query,scope,sectionId,onlySaved}=searchSelection(value,selection));input.value=query;target=article;
   const params=new URLSearchParams({q:query});if(onlySaved)params.set('saved','1');
   history.pushState(null,'',codeHref(code,article.id)+'?'+params);
   page=Math.max(0,Math.floor(selectedArticles().findIndex(entry=>entry.id===article.id)/pageSize));
   draw();scrollReading(true,article.id);
  }
 });
 const cleanupSearch=state.cleanupReader;state.cleanupReader=()=>{searchUI.cleanup();cleanupSearch();};
 document.querySelector('#saved-filter').onclick=()=>{onlySaved=!onlySaved;page=0;draw();};
 document.querySelector('#clear-section').onclick=()=>{sectionId=null;page=0;draw();};
 document.querySelectorAll('[data-scope]').forEach(b=>b.onclick=()=>{scope=b.dataset.scope;indexInitialized=false;query='';input.value='';sectionId=null;page=0;draw();});
 document.querySelector('#previous-page').onclick=event=>{page--;draw();scrollReading(event.detail===0);};
 document.querySelector('#next-page').onclick=event=>{page++;draw();scrollReading(event.detail===0);};
 draw();
 if(target)requestAnimationFrame(()=>{
  if(!active)return;
  const article=document.getElementById('art-'+target.id);
  const kind=params.has('mark')?'mark':'note',id=params.get(kind);
  const segment=id&&article&&[...article.querySelectorAll('[data-study-anchors]')].find(span=>JSON.parse(span.dataset.studyAnchors).some(([type,key])=>type===kind&&key===id));
  const destination=segment||article;
  if(segment){
   segment.tabIndex=-1;
   segment.focus({preventScroll:true});
  }
  destination?.scrollIntoView({block:'start'});
  if(segment&&code.kind!=='amendment')storageWrite('lexa-last-reading',{codeId:code.id,articleId:target.id});
  else rememberPosition();
 });
}
