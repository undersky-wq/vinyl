import {formatBpm} from './tempo.mjs';
import {readCatalogAnalysis,saveCatalogAnalysis} from './analysis-store.mjs';

function trackField(className,value=''){
  const field=document.createElement('span');
  field.className=className;
  field.textContent=value;
  return field;
}

export function connectLibrary(root,decks,notice,{parseKey,filterByKeys,sortByMetadata,onKeyValues,onVisibleTracks,saveOrder}){
  const rows=root.querySelector('#library-tracks');
  const empty=root.querySelector('#library-empty');
  const tracks=[];
  let query='';
  let styles=[];
  let sort=null;
  let selectedKeys=[];
  let canSaveAnalysis=false;
  let dragged=null;
  let dropRow=null;
  let saving=false;
  let disposed=false;
  const requests=new Map();
  const waveTargets=Object.values(decks).map(deck=>[deck,deck.ui('wave').parentElement]);

  function canReorder(){return !sort&&!selectedKeys.length&&!saving;}
  function renderAnalysis(track){
    const {analysis,bpm,key}=track;
    bpm.textContent=formatBpm(analysis?.bpm);
    const parsed=parseKey(analysis?.musicalKey);
    key.textContent=parsed?.label??analysis?.musicalKey??'—';
    if(parsed){
      key.classList.add('harmonic-key');
      key.dataset.harmonicKey=String(parsed.order);
      key.style.setProperty('--harmonic-key-light',parsed.light);
      key.style.setProperty('--harmonic-key-dark',parsed.dark);
    }
  }
  function publishKeyValues(){
    onKeyValues(tracks.map(track=>track.analysis?.musicalKey));
  }
  function rememberAnalysis(track,value){
    const {item}=track;
    if(!track.analysis){
      const result={
        bpm:value.bpm??null,musicalKey:value.musicalKey??null,offset:value.offset??0,
        source:value.bpm?'auto':'',keyAnalyzed:true,
      };
      track.analysis=result;
      saveCatalogAnalysis(item,result);
      if(!disposed){
        renderAnalysis(track);
        publishKeyValues();
        refreshList();
      }
    }
    if(disposed||!canSaveAnalysis||track.saved||track.savePending||!item.audioFileId||!item.audioRevision)return;
    track.savePending=true;
    const {bpm,musicalKey,offset}=track.analysis;
    void fetch('/api/audio/dj-analysis',{
      method:'PUT',
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify({audioFileId:item.audioFileId,audioRevision:item.audioRevision,bpm,musicalKey,offset}),
    }).then(response=>{
      if(!response.ok)throw Error('DJ analysis could not be saved');
      track.saved=true;
    }).catch(()=>{
      if(!disposed)notice('Не удалось сохранить анализ на сервере.');
    }).finally(()=>{track.savePending=false;});
  }
  function clearDropRow(){
    dropRow?.classList.remove('is-drop-before','is-drop-after');
    dropRow=null;
  }
  function endDrag(){
    dragged?.row.classList.remove('is-dragging');
    dragged=null;
    clearDropRow();
    for(const [,wave] of waveTargets)wave.classList.remove('is-library-drop-target');
  }
  async function moveTrack(track,target,after){
    if(track===target||!canReorder())return;
    const from=tracks.indexOf(track);
    const to=tracks.indexOf(target);
    if(from<0||to<0)return;
    const destination=to+Number(after)-Number(from<to);
    if(from===destination)return;
    const previous=tracks.slice();
    tracks.splice(from,1);
    tracks.splice(destination,0,track);
    refreshList();
    if(!saveOrder)return;
    saving=true;
    try{
      await saveOrder(tracks.map(({item})=>item.id));
    }catch{
      if(!disposed){
        tracks.splice(0,tracks.length,...previous);
        refreshList();
        notice('Не удалось сохранить порядок треков.');
      }
    }finally{
      saving=false;
    }
  }
  function makeRow(item){
    const {title,artist,cover}=item;
    const duration=Number.isFinite(item.durationSec)&&item.durationSec>0
      ? Math.floor(item.durationSec/60)+':'+String(Math.floor(item.durationSec%60)).padStart(2,'0')
      : item.durationRaw||'—';
    const row=document.createElement('div');
    row.className='playlist-track';
    row.draggable=true;
    if(item.id)row.dataset.trackId=item.id;
    row.setAttribute('role','listitem');
    const sleeve=trackField('playlist-track__cover');
    if(cover){
      const image=document.createElement('img');
      image.alt='';
      image.draggable=false;
      image.loading='lazy';
      image.src=cover;
      sleeve.append(image);
    }
    const grip=document.createElement('button');
    grip.type='button';
    grip.className='vinyl-dj-track-grip';
    grip.textContent='⠿';
    grip.dataset.djLabel='Перетащить трек';
    grip.setAttribute('aria-label',grip.dataset.djLabel);
    grip.setAttribute('aria-keyshortcuts','Alt+ArrowUp Alt+ArrowDown');
    grip.title=grip.dataset.djLabel;
    const number=trackField('playlist-track__number');
    const name=trackField('playlist-track__title');
    if(artist)name.append(trackField('playlist-track__artist',artist));
    name.append(trackField('playlist-track__name',title));
    name.title=[artist,title].filter(Boolean).join(' — ');
    const bpm=trackField('playlist-track__bpm');
    const key=trackField('playlist-track__key');
    const time=trackField('playlist-track__time',duration);
    const actions=trackField('playlist-track__actions');
    const saved=item.analysis??readCatalogAnalysis(item);
    const track={
      row,name:name.title.toLocaleLowerCase(),item,number,bpm,key,saved:!!item.analysis,
      analysis:saved?{...saved,source:saved.bpm?'auto':'',keyAnalyzed:true}:null,
    };
    renderAnalysis(track);
    for(const deck of Object.values(decks)){
      const button=document.createElement('button');
      button.type='button';
      button.textContent=deck.id;
      button.dataset.deck=deck.id;
      button.setAttribute('aria-label','Загрузить '+title+' в деку '+deck.id);
      button.onclick=()=>loadCatalogTrack(track,deck,button);
      actions.append(button);
    }
    row.append(sleeve,grip,number,name,bpm,key,time,actions);
    row.ondragstart=event=>{
      const button=event.target.closest('button');
      if((button&&button!==grip)||!event.dataTransfer){event.preventDefault();return;}
      event.dataTransfer.effectAllowed='copyMove';
      event.dataTransfer.setData('text/plain',title);
      dragged=track;
      row.classList.add('is-dragging');
    };
    row.ondragend=endDrag;
    row.ondragover=event=>{
      if(!dragged||dragged===track||!canReorder())return;
      event.preventDefault();
      event.dataTransfer.dropEffect='move';
      if(dropRow!==row)clearDropRow();
      dropRow=row;
      const box=row.getBoundingClientRect();
      const after=event.clientY>=box.top+box.height/2;
      row.classList.toggle('is-drop-before',!after);
      row.classList.toggle('is-drop-after',after);
    };
    row.ondragleave=event=>{
      if(dropRow===row&&!(event.relatedTarget instanceof Node&&row.contains(event.relatedTarget)))clearDropRow();
    };
    row.ondrop=event=>{
      if(!dragged||!canReorder())return;
      event.preventDefault();
      const from=dragged;
      const box=row.getBoundingClientRect();
      endDrag();
      void moveTrack(from,track,event.clientY>=box.top+box.height/2);
    };
    grip.onkeydown=event=>{
      if(!event.altKey||!['ArrowUp','ArrowDown'].includes(event.key)||!canReorder())return;
      event.preventDefault();
      const after=event.key==='ArrowDown';
      const visible=tracks.filter(entry=>!entry.row.hidden);
      const target=visible[visible.indexOf(track)+(after?1:-1)];
      if(target){
        void moveTrack(track,target,after);
        grip.focus({preventScroll:true});
      }
    };
    rows.append(row);
    return track;
  }
  function refreshList(){
    const matchingKeys=new Set(filterByKeys(tracks,selectedKeys,track=>track.analysis?.musicalKey));
    const sorted=sortByMetadata(tracks,sort,track=>({bpm:track.analysis?.bpm,key:track.analysis?.musicalKey}));
    const visible=[];
    let index=0;
    let current=rows.firstElementChild;
    for(const track of sorted){
      const {row}=track;
      const matchesStyle=!styles.length||styles.some(style=>track.item.styles?.includes(style));
      row.hidden=!matchesStyle||!matchingKeys.has(track)||!track.name.includes(query);
      if(!row.hidden){
        track.number.textContent=String(++index);
        visible.push(track);
      }
      if(row===current)current=current.nextElementSibling;
      else rows.insertBefore(row,current);
    }
    onVisibleTracks({
      tracks:visible.map(({item})=>({id:item.id,artist:item.artist,title:item.title,cover:item.cover||''})),
      positions:visible.map(({row})=>row.offsetTop),
    });
  }
  async function loadCatalogTrack(track,deck,button){
    const {item}=track;
    requests.get(deck.id)?.abort();
    const request=new AbortController();
    requests.set(deck.id,request);
    button.disabled=true;
    try{
      if(!track.file){
        const source=item.audioFileId?'/api/audio/dj-track/'+encodeURIComponent(item.audioFileId)+
          (item.audioRevision?'?'+new URLSearchParams({revision:item.audioRevision}):''):item.audioUrl;
        const response=await fetch(source,{signal:request.signal});
        if(!response.ok)throw Error('audio download failed');
        const blob=await response.blob();
        track.file=new File([blob],item.title+'.audio',{type:blob.type});
      }
      if(!request.signal.aborted)await deck.loadFile(track.file,{
        ...item,analysis:track.analysis,formatKey:value=>parseKey(value)?.label??value,
        onAnalysis:result=>rememberAnalysis(track,result),
      });
    }catch{
      if(!request.signal.aborted)notice('Не удалось загрузить аудио: '+item.title);
    }finally{
      button.disabled=false;
      if(requests.get(deck.id)===request)requests.delete(deck.id);
    }
  }
  function showCatalog(items,savingEnabled=false){
    canSaveAnalysis=savingEnabled;
    rows.replaceChildren();
    tracks.length=0;
    for(const item of items)tracks.push(makeRow(item));
    publishKeyValues();
    refreshList();
    empty.hidden=tracks.length>0;
  }
  for(const [deck,wave] of waveTargets){
    wave.ondragover=event=>{
      if(!dragged)return;
      event.preventDefault();
      event.dataTransfer.dropEffect='copy';
      wave.classList.add('is-library-drop-target');
    };
    wave.ondragleave=event=>{
      if(!(event.relatedTarget instanceof Node&&wave.contains(event.relatedTarget)))wave.classList.remove('is-library-drop-target');
    };
    wave.ondrop=event=>{
      if(!dragged)return;
      event.preventDefault();
      const track=dragged;
      endDrag();
      const button=track.row.querySelector('[data-deck="'+deck.id+'"]');
      void loadCatalogTrack(track,deck,button);
    };
    deck.audio.addEventListener('loadedmetadata',()=>{
      for(const track of tracks){
        const loaded=Boolean(track.file)&&deck.currentFile()===track.file;
        track.row.querySelector('[data-deck="'+deck.id+'"]').classList.toggle('active',loaded);
      }
    });
    deck.ui('files').hidden=true;
    deck.root.querySelector('label[for="'+deck.ui('files').id+'"]').hidden=true;
    deck.ui('queue').hidden=true;
    deck.ui('queue-count').parentElement.hidden=true;
  }
  return {
    showCatalog,
    search(value){query=value.trim().toLocaleLowerCase();refreshList();},
    filterStyles(values){styles=values;refreshList();},
    setTrackFilter(nextSort,keys){
      sort=nextSort;selectedKeys=keys;
      refreshList();rows.scrollTop=0;
    },
    dispose(){disposed=true;endDrag();for(const request of requests.values())request.abort();},
  };
}
