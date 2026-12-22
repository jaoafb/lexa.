import {escape,codeHref} from './presentation.js';
import {collections,normalize,articleById,articleLabel,searchLibraryReferences} from './data.js';
import {buildBackup,parseBackup,mergeBackup,deleteNote,getArticleNotes,countNotes,formatNoteDateTime} from './user-notes.js';
import {renderNoteTextWithRefs,setupReferencePreview} from './note-references.js';

export function createFavoritesPage({app,getSaved,setSaved,getNotes=()=>({}),setNotes=()=>{},getMarks=()=>({}),setMarks=()=>{},loadIndexes=async()=>{},storageWrite,toast,setCleanup}){
const favoritesView={query:'',filter:'all',scroll:0,href:null};
let favoriteUndo=null;
function favoritesPage(params=new URLSearchParams()){
 let saved=getSaved();
 let notes=getNotes();
 let marks=getMarks();
 document.title='Meus favoritos — Lexa';
 if(params.has('q'))favoritesView.query=params.get('q');
 app.innerHTML=`<section class="favorites-page"><a class="back" href="#">Biblioteca / sua seleção</a><h1>Meus favoritos</h1><p class="favorites-intro">Artigos, súmulas e anotações pessoais que você guardou, reunidos por norma.</p><p class="favorites-privacy">As marcações e anotações ficam somente neste navegador.</p><div class="favorites-layout"><div class="favorites-main"><div id="favorites-search-field"><label class="field-label" for="favorites-search">Localizar um dispositivo salvo ou anotação</label><div class="search favorites-search"><span aria-hidden="true">⌕</span><input id="favorites-search" placeholder="Norma, artigo, palavra ou anotação…" value="${escape(favoritesView.query)}"></div></div><div id="favorites-filters" class="favorites-filters" role="group" aria-label="Filtrar marcações e anotações" hidden><button type="button" data-fav-filter="all">Todos</button><button type="button" data-fav-filter="saved">Favoritos</button><button type="button" data-fav-filter="notes">Com anotações</button></div><div class="favorites-totals"><p id="favorites-count" role="status"></p><span>Agrupados por legislação</span></div><div id="favorites-feedback" class="favorites-feedback" hidden><span role="status"></span><button type="button" id="favorites-undo">Desfazer</button></div><div id="favorites-list"></div></div><aside class="favorites-help" aria-label="Sobre os favoritos"><div class="eyebrow">Sua biblioteca pessoal</div><h2>Salve o que importa.</h2><p>Use a estrela para favoritar e o ícone de lápis (✎) para registrar anotações pessoais em qualquer artigo.</p><div class="eyebrow">Privacidade</div><p>Seus favoritos e anotações não dependem de conta e não são sincronizados automaticamente.</p><p>Ao remover uma marcação ou anotação, você poderá desfazer a ação.</p><div class="eyebrow">Backup local</div><p>Exporte seus favoritos e anotações em um arquivo JSON ou restaure em outro navegador sem perder os itens atuais.</p><div class="favorites-backup-actions"><button type="button" id="backup-export">Exportar backup (.json)</button><button type="button" id="backup-import">Importar backup (.json)</button><input type="file" id="backup-file" accept="application/json,.json" hidden></div><p id="backup-status" class="backup-status" role="status"></p></aside></div></section>`;
 const input=document.querySelector('#favorites-search'),feedback=document.querySelector('#favorites-feedback');
 const filtersBar=document.querySelector('#favorites-filters'),backupStatus=document.querySelector('#backup-status');
 let undoTimer;
 const entries=()=>{
  const keys=[...new Set([...saved,...Object.keys(notes)])];
  return keys.map(key=>{
   const separator=key.indexOf('/'),code=collections.find(c=>c.id===key.slice(0,separator));
   const article=code&&articleById(code,key.slice(separator+1));
   const isSaved=saved.includes(key);
   const noteList=getArticleNotes(notes,key);
   return {key,code,article,isSaved,noteList};
  });
 };
 function showUndo(message){
  clearTimeout(undoTimer);
  const available=favoriteUndo&&favoriteUndo.until>Date.now();
  feedback.hidden=!available;
  if(!available)return;
  feedback.querySelector('[role=status]').textContent=message||'Item removido. Você pode desfazer esta ação.';
  undoTimer=setTimeout(()=>{if(document.activeElement===document.querySelector('#favorites-undo'))(document.querySelector('[data-remove-favorite],[data-remove-note]')||document.querySelector('.favorites-empty a')||input).focus({preventScroll:true});feedback.hidden=true;favoriteUndo=null;},favoriteUndo.until-Date.now());
 }
 function draw(){
  const q=normalize(input.value).trim(),all=entries();
  const noteCount=Object.keys(notes).length;
  if(!noteCount)favoritesView.filter='all';
  filtersBar.hidden=!noteCount;
  filtersBar.querySelectorAll('[data-fav-filter]').forEach(button=>{
   const active=button.dataset.favFilter===favoritesView.filter;
   button.classList.toggle('active',active);
   button.setAttribute('aria-pressed',String(active));
  });
  const scoped=all.filter(item=>favoritesView.filter==='saved'?item.isSaved:favoritesView.filter==='notes'?item.noteList.length>0:true);
  const references=searchLibraryReferences(input.value);
  const matches=scoped.filter(({key,code,article,noteList})=>!q||(references!==null?references.some(result=>result.code.id===code?.id&&result.article.id===article?.id):normalize((code?code.name+' '+code.short+' '+(article?articleLabel(article)+' '+article.text:key):key)+' '+noteList.map(n=>n.title+' '+n.text).join(' ')).includes(q)));
  const groups=collections.map(code=>({code,items:matches.filter(item=>item.code?.id===code.id)}));
  const unknown=matches.filter(item=>!item.code);if(unknown.length)groups.push({code:null,items:unknown});
  document.querySelector('#favorites-search-field').hidden=!all.length;
  const unit=favoritesView.filter==='notes'?(matches.length===1?'anotação':'anotações'):(noteCount&&favoritesView.filter==='all'?(matches.length===1?'item salvo':'itens salvos'):(matches.length===1?'favorito':'favoritos'));
  const found=favoritesView.filter==='notes'?(matches.length===1?' encontrada':' encontradas'):(matches.length===1?' encontrado':' encontrados');
  document.querySelector('#favorites-count').textContent=`${matches.length} ${unit}${q?found:''}`;
  document.querySelector('#favorites-list').innerHTML=matches.length?groups.filter(group=>group.items.length).map(({code,items},groupIndex)=>`<section class="favorite-group"><div class="favorite-group-label">${String(groupIndex+1).padStart(2,'0')} / ${escape(code?.area||'Indisponíveis')}</div><h2>${code?escape(code.name):'Marcações indisponíveis'} <span>${items.length} ${code?.kind==='sumulas'?'súmula(s)':'artigo(s)'}</span></h2><ul>${items.map(({key,article,isSaved,noteList})=>{
   const label=article?articleLabel(article):key;
   const paragraph=article?.paragraphs.find(p=>p.runs.some(run=>!run.deleted&&run.text.trim()));
   const preview=paragraph?.runs.filter(run=>!run.deleted).map(run=>run.text).join('')||article?.text||'';
   const noteBlock=noteList.length?`<div class="favorite-notes-list">${noteList.map(n=>{const stamp=formatNoteDateTime(n.updatedAt||n.createdAt);const displayTitle=n.title.startsWith('Anotação Pessoal - ')?'Anotação Pessoal':n.title;const quoteBlock=n.anchor?.quote?`<blockquote class="favorite-note-quote">“${escape(n.anchor.quote.slice(0,180))}${n.anchor.quote.length>180?'…':''}”</blockquote>`:'';return `<div class="favorite-note-preview"><span class="favorite-note-tag">${escape(displayTitle)}${stamp?' - '+escape(stamp):''}</span>${quoteBlock}<p>${renderNoteTextWithRefs(n.text)}</p></div>`;}).join('')}</div>`:'';
   const actions=`${isSaved?`<button data-remove-favorite="${escape(key)}" aria-label="Remover favorito ${escape(label)}${code?' de '+escape(code.short):''}">Remover</button>`:''}${noteList.length?`<button class="remove-note-btn" data-remove-note="${escape(key)}" aria-label="Remover ${noteList.length>1?'anotações':'anotação'} ${escape(label)}${code?' de '+escape(code.short):''}">${noteList.length>1?`Remover anotações (${noteList.length})`:'Remover anotação'}</button>`:''}`;
   return `<li class="favorite-entry"><div>${article?`<a class="favorite-link" href="${codeHref(code,article.id)}"><strong>${escape(label)}</strong><span aria-hidden="true">→</span></a>${['cancelled','pending','suspended'].includes(article.status)?`<small class="favorite-status">${{cancelled:'Cancelada',pending:'Pendente de publicação',suspended:'Suspensa'}[article.status]} — conforme indicado na edição</small>`:''}<p>${escape(preview.slice(0,220))}${preview.length>220?'…':''}</p>${noteBlock}<a class="favorite-open" href="${codeHref(code,article.id)}" aria-label="Abrir ${escape(label)} de ${escape(code.short)}">Abrir ${escape(code.short)} ↗</a>`:`<strong>${escape(label)}</strong><small class="favorite-status">Indisponível nesta edição</small><p>Esta referência não foi encontrada na edição atual. A marcação foi mantida para sua conferência.</p>${noteBlock}`}</div>${actions}</li>`;
  }).join('')}</ul></section>`).join(''):`<div class="favorites-empty"><span aria-hidden="true">☆</span><h2>${all.length?'Nenhum favorito encontrado':'Nenhum favorito salvo'}</h2><p>${all.length?'Tente o nome da norma, o número ou uma palavra do texto ou anotação.':'Use a estrela ou o ícone de lápis (✎) ao lado de um artigo ou súmula para salvá-lo neste navegador.'}</p><a href="#">Voltar à biblioteca</a></div>`;
  document.querySelectorAll('[data-remove-favorite]').forEach(button=>button.onclick=()=>{
   const key=button.dataset.removeFavorite,position=saved.indexOf(key);
   const buttons=[...document.querySelectorAll('[data-remove-favorite]')],index=buttons.indexOf(button);
   saved=saved.filter(item=>item!==key);setSaved(saved);
   favoriteUndo={kind:'saved',key,position,until:Date.now()+8000};
   const persisted=storageWrite('lexa-saved',saved);
   draw();showUndo(persisted?'Favorito removido.':'Remoção temporária: armazenamento indisponível.');
   const remaining=document.querySelectorAll('[data-remove-favorite]');(remaining[Math.min(index,remaining.length-1)]||document.querySelector('#favorites-undo')).focus({preventScroll:true});
  });
  document.querySelectorAll('[data-remove-note]').forEach(button=>button.onclick=()=>{
   const key=button.dataset.removeNote,previousNotes=getArticleNotes(notes,key);
   notes=deleteNote(notes,key);setNotes(notes);
   favoriteUndo={kind:'note',key,notes:previousNotes,until:Date.now()+8000};
   const persisted=storageWrite('lexa-notes',notes);
   draw();showUndo(persisted?(previousNotes.length>1?'Anotações removidas.':'Anotação removida.'):'Remoção temporária: armazenamento indisponível.');
   document.querySelector('#favorites-undo')?.focus({preventScroll:true});
  });
 }
 filtersBar.querySelectorAll('[data-fav-filter]').forEach(button=>button.onclick=()=>{
  favoritesView.filter=button.dataset.favFilter;draw();
 });
 document.querySelector('#favorites-undo').onclick=()=>{
  if(!favoriteUndo||favoriteUndo.until<=Date.now())return;
  if(favoriteUndo.kind==='note'){
   notes={...notes,[favoriteUndo.key]:favoriteUndo.notes};setNotes(notes);
   const persisted=storageWrite('lexa-notes',notes);favoriteUndo=null;clearTimeout(undoTimer);feedback.hidden=true;draw();
   toast(persisted?'Anotação restaurada':'Restauração temporária: armazenamento indisponível');
   return;
  }
  const {key,position}=favoriteUndo;
  if(!saved.includes(key))saved.splice(Math.min(position,saved.length),0,key);
  setSaved(saved);
  const persisted=storageWrite('lexa-saved',saved);favoriteUndo=null;clearTimeout(undoTimer);feedback.hidden=true;draw();
  ([...document.querySelectorAll('[data-remove-favorite]')].find(button=>button.dataset.removeFavorite===key)||input).focus({preventScroll:true});
  toast(persisted?'Favorito restaurado':'Restauração temporária: armazenamento indisponível');
 };
 document.querySelector('#backup-export').onclick=()=>{
  const payload=buildBackup({saved,notes,marks});
  const blob=new Blob([JSON.stringify(payload,null,2)+'\n'],{type:'application/json'});
  const url=URL.createObjectURL(blob);
  const link=document.createElement('a');
  link.href=url;link.download=`lexa-backup-${new Date().toISOString().slice(0,10)}.json`;
  document.body.append(link);link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
  const msg=`Backup exportado (${payload.saved.length} favorito(s) e ${countNotes(payload.notes)} anotação(ões)).`;
  backupStatus.textContent=msg;toast('Backup exportado');
 };
 const fileInput=document.querySelector('#backup-file');
 document.querySelector('#backup-import').onclick=()=>fileInput.click();
 fileInput.onchange=async()=>{
  const file=fileInput.files?.[0];fileInput.value='';
  if(!file)return;
  try{
   const incoming=parseBackup(await file.text());
   const merged=mergeBackup({saved,notes,marks},incoming);
   saved=merged.saved;notes=merged.notes;marks=merged.marks;
   setSaved(saved);setNotes(notes);setMarks(marks);
   const savedOk=storageWrite('lexa-saved',saved),notesOk=storageWrite('lexa-notes',notes),marksOk=storageWrite('lexa-marks',marks);
   const trackedKeys=[...saved,...Object.keys(notes)];
   await loadIndexes(collections.filter(code=>trackedKeys.some(key=>key.startsWith(code.id+'/'))));
   draw();
   const summary=`Backup importado: +${merged.addedSaved} favorito(s), +${merged.addedNotes} anotação(ões)${merged.updatedNotes?`, ${merged.updatedNotes} atualizada(s)`:''}${merged.addedMarks?`, +${merged.addedMarks} marcação(ões)`:''}.`;
   backupStatus.textContent=savedOk&&notesOk&&marksOk?summary:summary+' (armazenamento local indisponível)';
   toast('Backup importado');
  }catch(error){
   backupStatus.textContent=error.message||'Não foi possível importar este arquivo.';
   toast('Erro ao importar backup');
  }
 };
 input.addEventListener('input',()=>{favoritesView.query=input.value;favoritesView.scroll=0;favoritesView.href=null;const query=new URLSearchParams();if(input.value)query.set('q',input.value);history.replaceState(history.state,'','#/favoritos'+(query.size?'?'+query:''));draw();});
 const cleanupRefPreview=setupReferencePreview({root:app,loadIndexes});
 setCleanup(()=>{cleanupRefPreview();clearTimeout(undoTimer);favoritesView.query=input.value;favoritesView.scroll=scrollY;favoritesView.href=document.activeElement?.closest('.favorite-link,.favorite-open')?.getAttribute('href')||null;});
 draw();showUndo();
 requestAnimationFrame(()=>{if(!document.querySelector('.favorites-page'))return;window.scrollTo({top:favoritesView.scroll,behavior:'instant'});if(favoritesView.href)[...document.querySelectorAll('.favorite-link,.favorite-open')].find(link=>link.getAttribute('href')===favoritesView.href)?.focus({preventScroll:true});});
}

return favoritesPage;
}
