import {articleStatusLabel,escape,codeHref} from './presentation.js';
import {collections,normalize,articleById,articleLabel,searchLibraryReferences} from './data.js';
import {buildBackup,parseBackup,mergeBackup,deleteNote,updateNote,getArticleNotes,getArticleMarks,getEntryTags as readEntryTags,setEntryTags as updateEntryTags,allEntryTags,parseTagsList,tagKey} from './user-notes.js';
import {renderNoteTextWithRefs,setupReferencePreview} from './note-references.js';

export function createFavoritesPage({app,getSaved,setSaved,getNotes=()=>({}),setNotes=()=>{},getMarks=()=>({}),setMarks=()=>{},getEntryTags=()=>({}),setEntryTags=()=>{},loadIndexes=async()=>{},storageWrite,toast,setCleanup}){
const favoritesView={query:'',filter:'all',code:'',tag:'',scroll:0,href:null};
const types={all:'Tudo',saved:'Favoritos',marks:'Grifos',notes:'Anotações'};
const removalLabels={saved:'Favorito',mark:'Grifo',note:'Anotação'};
const studyHref=(code,article,kind,id)=>codeHref(code,article.id)+(kind?'?'+new URLSearchParams({[kind]:id}):'');
const excerpt=(text,length)=>text.length>length?text.slice(0,length).trimEnd()+'…':text;
let favoriteUndo=null;
function favoritesPage(params=new URLSearchParams()){
 let saved=getSaved();
 let notes=getNotes();
 let marks=getMarks();
 let entryTags=getEntryTags();
 let editingTagsKey=null;
 let editingNote=null,active=true;
 const expanded=new Set();
 document.title='Meus estudos — Lexa';
 if(params.has('q'))favoritesView.query=params.get('q');
 app.innerHTML=`<section class="favorites-page" aria-labelledby="studies-title">
 <div class="studies-hero"><div><div class="home-kicker">Biblioteca pessoal</div><h1 id="studies-title">Meus estudos</h1><p class="favorites-intro">Seus favoritos, grifos e anotações, reunidos por norma e artigo.</p></div>
 <div id="favorites-search-field"><label class="home-search-label" for="favorites-search">Buscar em artigos e anotações</label><div class="search home-search favorites-search"><svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4.5 4.5"/></svg><input type="search" id="favorites-search" placeholder="Ex.: Art. 5 CF ou uma palavra da nota" value="${escape(favoritesView.query)}"></div></div>
 <section class="studies-backup" aria-labelledby="studies-backup-title"><h2 id="studies-backup-title">Backup local</h2><p class="favorites-privacy">Seus estudos ficam salvos apenas neste navegador.</p><div class="favorites-backup-actions"><button type="button" id="backup-export">Exportar</button><button type="button" id="backup-import">Importar</button><input type="file" id="backup-file" accept="application/json,.json" hidden></div><p id="backup-status" class="backup-status" role="status"></p></section></div>
 <div class="studies-toolbar"><div id="favorites-filters" class="favorites-filters" role="group" aria-label="Tipo de estudo">${Object.entries(types).map(([id,label])=>`<button type="button" data-fav-filter="${id}" aria-pressed="false">${label}</button>`).join('')}</div>
 <div class="studies-selects"><label for="favorites-code">Lei<select id="favorites-code"></select></label><label for="favorites-tag">Etiqueta<select id="favorites-tag"></select></label></div></div>
 <p id="favorites-count" class="sr-only" role="status"></p><div id="favorites-feedback" class="favorites-feedback" hidden><span role="status"></span><button type="button" id="favorites-undo">Desfazer</button></div><div id="favorites-list"></div></section>`;
 const input=document.querySelector('#favorites-search'),feedback=document.querySelector('#favorites-feedback');
 const filtersBar=document.querySelector('#favorites-filters'),codeFilter=document.querySelector('#favorites-code'),tagFilter=document.querySelector('#favorites-tag'),backupStatus=document.querySelector('#backup-status'),list=document.querySelector('#favorites-list'),undo=document.querySelector('#favorites-undo');
 let undoTimer;
 const entries=()=>{
  const keys=[...new Set([...saved,...Object.keys(notes),...Object.keys(marks)])];
  return keys.map(key=>{
   const separator=key.indexOf('/'),code=collections.find(c=>c.id===key.slice(0,separator));
   const article=code&&articleById(code,key.slice(separator+1));
   const isSaved=saved.includes(key);
   const noteList=getArticleNotes(notes,key);
   const tags=allEntryTags(entryTags,notes,key);
   const directTags=readEntryTags(entryTags,key);
   return {key,code,article,isSaved,noteList,markList:getArticleMarks(marks,key),tags,directTags};
  });
 };
 function showUndo(message){
  clearTimeout(undoTimer);
  const available=favoriteUndo&&favoriteUndo.until>Date.now();
  feedback.hidden=!available;
  if(!available)return;
  feedback.querySelector('[role=status]').textContent=message||favoriteUndo.message;
  undoTimer=setTimeout(()=>{if(document.activeElement===undo)input.focus({preventScroll:true});feedback.hidden=true;favoriteUndo=null;},favoriteUndo.until-Date.now());
 }
 function noteCard(note,key,code,article){
  const title=note.title.startsWith('Anotação Pessoal - ')?'Anotação pessoal':note.title;
  const token=JSON.stringify([key,note.id]);
  const isExpanded=expanded.has(token);
  const long=note.text.length>260||note.text.split('\n').length>4;
  const snippet=excerpt(note.text.split('\n').slice(0,4).join('\n'),260);
  const summary=snippet.endsWith('…')?snippet:snippet+'…';
  return `<div class="favorite-note-preview" data-study-note="${escape(note.id)}"><div class="study-item-heading"><strong>${escape(title)}</strong><span>Anotação</span></div>
  ${note.anchor?.quote?`<blockquote class="study-quote">“${escape(excerpt(note.anchor.quote,220))}”</blockquote>`:''}
  <p>${renderNoteTextWithRefs(long&&!isExpanded?summary:note.text)}</p>
  <div class="study-actions">
  ${long?`<button type="button" data-expand-note="${escape(note.id)}" aria-expanded="${isExpanded}">${isExpanded?'Recolher nota':'Expandir nota'}</button>`:''}
  ${article?`<a class="study-jump" href="${escape(studyHref(code,article,'note',note.id))}">${note.anchor?'Ir ao trecho':'Ir ao artigo'} <span aria-hidden="true">↗</span></a>`:''}
  <button type="button" data-edit-note="${escape(note.id)}" aria-label="Editar nota: ${escape(title)}">Editar nota</button>
    <button type="button" data-remove-note="${escape(note.id)}" aria-label="Remover nota: ${escape(title)}">Remover nota</button></div>
  ${editingNote===token?`<form class="study-editor" data-note-form="${escape(note.id)}"><label>Título<input name="title" maxlength="120" value="${escape(note.title)}"></label><label>Nota<textarea name="text" rows="5" required maxlength="20000">${escape(note.text)}</textarea></label><label>Etiquetas<input name="tags" maxlength="200" value="${escape((note.tags||[]).join(', '))}"></label><div class="study-actions"><button type="submit">Salvar nota</button><button type="button" data-cancel-note="${escape(note.id)}">Cancelar</button></div></form>`:''}</div>`;
 }
 function entryCard({key,code,article,isSaved,noteList,markList,tags,directTags}){
  const label=article?articleLabel(article):key;
  const firstMark=markList[0],firstNote=noteList.find(n=>n.anchor);
  const href=article&&studyHref(code,article,firstMark?'mark':firstNote?'note':null,firstMark?.id??firstNote?.id);
  return `<li class="favorite-entry" data-study-key="${escape(key)}"><div class="study-entry-head">
  <h3>${article?`<a class="favorite-link" href="${escape(href)}">${escape(label)} <span aria-hidden="true">→</span></a>`:escape(label)}</h3>
  ${isSaved?`<span class="study-saved"><span aria-hidden="true">★</span> Favorito</span>`:''}</div>
  ${!article?'<p class="favorite-status">Indisponível nesta edição. A referência não foi encontrada, mas seu estudo foi mantido.</p>':articleStatusLabel(article)?`<p class="favorite-status">${escape(articleStatusLabel(article))} — conforme indicado na edição</p>`:''}
  ${markList.length?`<ul class="study-items">${markList.map(mark=>`<li class="study-mark"><div class="study-item-heading"><strong>${mark.style==='bold'?'Trecho em negrito':'Grifo'}</strong></div>
  ${mark.quote?`<blockquote class="study-quote">“${escape(excerpt(mark.quote,260))}”</blockquote>`:''}<div class="study-actions">${article?`<a class="study-jump" href="${escape(studyHref(code,article,'mark',mark.id))}">Ir ao trecho <span aria-hidden="true">↗</span></a>`:''}<button type="button" data-remove-mark="${escape(mark.id)}">${mark.style==='bold'?'Remover negrito':'Remover grifo'}</button></div></li>`).join('')}</ul>`:''}
  ${noteList.length?`<div class="favorite-notes-list">${noteList.map(note=>noteCard(note,key,code,article)).join('')}</div>`:''}
  <div class="study-actions study-entry-actions">${tags.map(t=>`<button type="button" class="study-tag" data-tag-filter-inline="${escape(tagKey(t))}">#${escape(t)}</button>`).join('')}
  <button type="button" data-edit-tags="${escape(key)}" aria-expanded="${editingTagsKey===key}">${directTags.length?'Editar etiquetas':'+ Etiqueta'}</button>
  ${isSaved?`<button type="button" data-remove-favorite="${escape(key)}" aria-label="Remover favorito: ${escape(label)}${code?' de '+escape(code.short):''}">Remover favorito</button>`:''}</div>
  ${editingTagsKey===key?`<form class="study-editor" data-tag-form><label>Etiquetas de ${escape(label)}<input data-tags-input="${escape(key)}" maxlength="200" placeholder="Ex.: OAB, revisão" value="${escape(directTags.join(', '))}"></label><div class="study-actions"><button type="submit" data-save-tags="${escape(key)}">Salvar etiquetas</button><button type="button" data-cancel-tags>Cancelar</button></div></form>`:''}</li>`;
 }
 function draw(){
  const q=normalize(input.value).trim(),qTag=q.replace(/^#+/,'')||q,all=entries();
  const codes=collections.filter(code=>all.some(item=>item.code===code));
  const tags=new Map(all.flatMap(item=>item.tags.map(t=>[tagKey(t),t])));
  const setOptions=(select,placeholder,options,field)=>{
   select.innerHTML=`<option value="">${placeholder}</option>${options.map(([value,label])=>`<option value="${escape(value)}">${escape(label)}</option>`).join('')}`;
   select.value=options.some(([value])=>value===favoritesView[field])?favoritesView[field]:'';
   // Retain the selected value across removing and undoing the last match.
   if(favoritesView[field]&&!select.value){select.add(new Option('Sem itens nesta seleção',favoritesView[field]));select.value=favoritesView[field];}
  };
  setOptions(codeFilter,'Todas as leis',codes.map(code=>[code.id,code.name]),'code');
  setOptions(tagFilter,'Todas as etiquetas',[...tags].sort((a,b)=>a[1].localeCompare(b[1],'pt-BR')),'tag');
  filtersBar.querySelectorAll('[data-fav-filter]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.favFilter===favoritesView.filter)));
  const scoped=all.filter(item=>(favoritesView.filter==='all'||(favoritesView.filter==='saved'&&item.isSaved)||(favoritesView.filter==='notes'&&item.noteList.length)||(favoritesView.filter==='marks'&&item.markList.length))
   &&(!favoritesView.code||item.code?.id===favoritesView.code)&&(!favoritesView.tag||item.tags.some(t=>tagKey(t)===favoritesView.tag)));
  const references=searchLibraryReferences(input.value);
  const matches=scoped.filter(({key,code,article,noteList,markList,tags})=>!q||references?.some(result=>result.code.id===code?.id&&result.article.id===article?.id)||
   normalize([key,code?.name,code?.short,article&&articleLabel(article),article?.text,...noteList.map(n=>`${n.title} ${n.text}`),...markList.map(mark=>mark.quote),...tags].filter(Boolean).join(' ')).includes(qTag));
  const groups=new Map();
  for(const item of matches){if(!groups.has(item.code))groups.set(item.code,[]);groups.get(item.code).push(item);}
  document.querySelector('#favorites-count').textContent=matches.length===1?'1 artigo ou súmula na seleção':`${matches.length} artigos ou súmulas na seleção`;
  list.innerHTML=matches.length?[...codes,undefined].filter(code=>groups.has(code)).map(code=>`<section class="favorite-group"><div class="study-group-heading">${code?`<span class="study-sigla">${escape(code.short)}</span>`:''}<h2>${code?escape(code.name):'Referências indisponíveis'}</h2></div><ul class="study-entries">${groups.get(code).sort((a,b)=>a.key.localeCompare(b.key,'pt-BR',{numeric:true})).map(entryCard).join('')}</ul></section>`).join(''):`<div class="favorites-empty"><span class="study-empty-icon" aria-hidden="true">${all.length?'⌕':'☆'}</span><h2>${all.length?'Nenhum resultado':'Nenhum estudo salvo'}</h2><p>${all.length?'Tente outra busca ou ajuste os filtros de tipo, lei e etiqueta.':'Abra um artigo ou súmula, selecione um trecho e escolha grifar ou anotar. Para guardar o artigo inteiro, use a estrela.'}</p>${all.length?'<button type="button" data-clear-studies>Limpar busca e filtros</button>':'<a href="#">Explorar a biblioteca <span aria-hidden="true">→</span></a>'}</div>`;
 }
 filtersBar.querySelectorAll('[data-fav-filter]').forEach(button=>button.onclick=()=>{
  favoritesView.filter=button.dataset.favFilter;draw();
 });
 codeFilter.onchange=()=>{favoritesView.code=codeFilter.value;draw();};
 tagFilter.onchange=()=>{favoritesView.tag=tagFilter.value;draw();};
 const changeCollection=(source,key,items)=>{
  const next={...source};
  if(items.length)next[key]=items;
  else delete next[key];
  return next;
 };
 const persistNotes=value=>{notes=value;setNotes(notes);return storageWrite('lexa-notes',notes);};
 const persistMarks=value=>{marks=value;setMarks(marks);return storageWrite('lexa-marks',marks);};
 const persistSaved=value=>{saved=value;setSaved(saved);return storageWrite('lexa-saved',saved);};
 const rowFor=key=>list.querySelector(`[data-study-key="${CSS.escape(key)}"]`);
 const focusRow=(key,selector)=>{(rowFor(key)?.querySelector(selector)||input).focus({preventScroll:true});};
 function remove(kind,key,id){
  let position,item,persisted;
  if(kind==='saved'){
   position=saved.indexOf(key);if(position<0)return;
   persisted=persistSaved(saved.filter(value=>value!==key));
  }else{
   const current=kind==='note'?getArticleNotes(notes,key):getArticleMarks(marks,key);
   position=current.findIndex(value=>value.id===id);if(position<0)return;
   item=current[position];
   persisted=kind==='note'?persistNotes(deleteNote(notes,key,id)):persistMarks(changeCollection(marks,key,current.filter(value=>value.id!==id)));
  }
  const label=item?.style==='bold'?'Trecho em negrito':removalLabels[kind];
  const message=`${label} ${kind==='note'?'removida':'removido'}.${persisted?'':' Remoção temporária: armazenamento indisponível.'}`;
  favoriteUndo={kind,key,position,item,label,message,until:Date.now()+8000};
  editingNote=null;editingTagsKey=null;draw();showUndo();undo.focus();
 }
 list.onclick=event=>{
  const button=event.target.closest('button[type="button"]');
  if(!button)return;
  const data=button.dataset;
  if('clearStudies' in data){
   Object.assign(favoritesView,{filter:'all',code:'',tag:''});input.value='';input.dispatchEvent(new Event('input'));input.focus();return;
  }
  const key=button.closest('[data-study-key]')?.dataset.studyKey;
  if(!key)return;
  if(data.removeFavorite)return remove('saved',key);
  if(data.removeMark)return remove('mark',key,data.removeMark);
  if(data.removeNote)return remove('note',key,data.removeNote);
  if(data.tagFilterInline){favoritesView.tag=favoritesView.tag===data.tagFilterInline?'':data.tagFilterInline;draw();tagFilter.focus();return;}
  if(data.editTags||'cancelTags' in data){
   editingTagsKey=data.editTags&&editingTagsKey!==key?key:null;editingNote=null;draw();
   focusRow(key,editingTagsKey?'[data-tags-input]':'[data-edit-tags]');return;
  }
  const id=data.expandNote||data.editNote||data.cancelNote;
  if(id){
   const token=JSON.stringify([key,id]),selector=`[data-study-note="${CSS.escape(id)}"]`;
   if(data.expandNote){if(expanded.has(token))expanded.delete(token);else expanded.add(token);}
   else{editingTagsKey=null;editingNote=data.editNote?token:null;}
   draw();focusRow(key,selector+(data.expandNote?' [data-expand-note]':data.editNote?' textarea':' [data-edit-note]'));
  }
 };
 list.onsubmit=event=>{
  event.preventDefault();
  const form=event.target,key=form.closest('[data-study-key]')?.dataset.studyKey;
  if(!key)return;
  if(form.hasAttribute('data-tag-form')){
   entryTags=updateEntryTags(entryTags,key,parseTagsList(form.querySelector('input').value));setEntryTags(entryTags);
   const ok=storageWrite('lexa-tags',entryTags);
   editingTagsKey=null;draw();focusRow(key,'[data-edit-tags]');
   toast(ok?'Etiquetas salvas':'Etiquetas temporárias: armazenamento indisponível');
  }else if(form.hasAttribute('data-note-form')){
   const id=form.dataset.noteForm,text=form.elements.text.value.trim();
   if(!text){form.elements.text.focus();return;}
   const ok=persistNotes(updateNote(notes,key,id,{text,title:form.elements.title.value,tags:parseTagsList(form.elements.tags.value)}));
   editingNote=null;draw();focusRow(key,`[data-edit-note="${CSS.escape(id)}"]`);
   toast(ok?'Nota atualizada':'Nota temporária: armazenamento indisponível');
  }
 };
 undo.onclick=()=>{
  if(!favoriteUndo||favoriteUndo.until<=Date.now())return;
  const {kind,key,position,item,label}=favoriteUndo;
  const current=(kind==='saved'?saved:kind==='note'?getArticleNotes(notes,key):getArticleMarks(marks,key)).slice();
  if(!current.some(value=>kind==='saved'?value===key:value.id===item.id))current.splice(position,0,item||key);
  const persisted=kind==='saved'?persistSaved(current):kind==='note'?persistNotes(changeCollection(notes,key,current)):persistMarks(changeCollection(marks,key,current));
  favoriteUndo=null;showUndo();draw();
  focusRow(key,kind==='saved'?'[data-remove-favorite]':`[data-remove-${kind}="${CSS.escape(item.id)}"]`);
  toast(persisted?`${label} ${kind==='note'?'restaurada':'restaurado'}`:'Restauração temporária: armazenamento indisponível');
 };
 document.querySelector('#backup-export').onclick=()=>{
  const payload=buildBackup({saved,notes,marks,entryTags});
  const blob=new Blob([JSON.stringify(payload,null,2)+'\n'],{type:'application/json'});
  const url=URL.createObjectURL(blob);
  const link=document.createElement('a');
  link.href=url;link.download=`lexa-backup-${new Date().toISOString().slice(0,10)}.json`;
  document.body.append(link);link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
  backupStatus.textContent='Backup exportado.';toast('Backup exportado');
 };
 const fileInput=document.querySelector('#backup-file');
 document.querySelector('#backup-import').onclick=()=>fileInput.click();
 fileInput.onchange=async()=>{
  const file=fileInput.files?.[0];fileInput.value='';
  if(!file)return;
  try{
   const incoming=parseBackup(await file.text());
   if(!active)return;
   const merged=mergeBackup({saved,notes,marks,entryTags},incoming);
   saved=merged.saved;notes=merged.notes;marks=merged.marks;entryTags=merged.entryTags;
   setSaved(saved);setNotes(notes);setMarks(marks);setEntryTags(entryTags);
   const savedOk=storageWrite('lexa-saved',saved),notesOk=storageWrite('lexa-notes',notes),marksOk=storageWrite('lexa-marks',marks),tagsOk=storageWrite('lexa-tags',entryTags);
   const trackedKeys=[...saved,...Object.keys(notes),...Object.keys(marks)];
   await loadIndexes(collections.filter(code=>trackedKeys.some(key=>key.startsWith(code.id+'/')))).catch(()=>{});
   if(!active)return;
   draw();
   const summary='Backup importado. Seus estudos foram reunidos neste navegador.';
   backupStatus.textContent=savedOk&&notesOk&&marksOk&&tagsOk?summary:summary+' (armazenamento local indisponível)';
   toast('Backup importado');
  }catch(error){
   if(!active)return;
   backupStatus.textContent=error.message||'Não foi possível importar este arquivo.';
   toast('Erro ao importar backup');
  }
 };
 input.addEventListener('input',()=>{favoritesView.query=input.value;favoritesView.scroll=0;favoritesView.href=null;const query=new URLSearchParams();if(input.value)query.set('q',input.value);history.replaceState(history.state,'','#/favoritos'+(query.size?'?'+query:''));draw();});
 const cleanupRefPreview=setupReferencePreview({root:app,loadIndexes});
 setCleanup(()=>{active=false;cleanupRefPreview();clearTimeout(undoTimer);favoritesView.query=input.value;favoritesView.scroll=scrollY;favoritesView.href=document.activeElement?.closest('.favorite-link,.study-jump')?.getAttribute('href')||null;});
 draw();showUndo();
 requestAnimationFrame(()=>{if(!active)return;window.scrollTo({top:favoritesView.scroll,behavior:'instant'});if(favoritesView.href)[...list.querySelectorAll('.favorite-link,.study-jump')].find(link=>link.getAttribute('href')===favoritesView.href)?.focus({preventScroll:true});});
}

return favoritesPage;
}
