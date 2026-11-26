import {formatBpm} from './tempo.mjs';
import {analyzeDecoded,MAX_ANALYSIS_BYTES,readCatalogAnalysis,saveCatalogAnalysis} from './analysis-store.mjs';
import {deckAudioContext} from './audio-context.mjs';

function trackField(className,value=''){
  const field=document.createElement('span');
  field.className=className;
  field.textContent=value;
  return field;
}

export function connectLibrary(root,decks,notice,{parseKey,filterByKeys,sortByMetadata,onKeyValues,onVisibleTracks,saveOrder}){
  const rows=root.querySelector('#library-tracks');
  const empty=root.querySelector('#library-empty');
  const analysisControls=root.querySelector('#library-analysis');
  const analyzeButton=root.querySelector('#library-analyze');
  const analysisStatus=root.querySelector('#library-analysis-status');
  const tracks=[];
  let query='';
  let styles=[];
  let sort=null;
  let selectedKeys=[];
  let canSaveAnalysis=false;
  let dragged=null;
  let dropRow=null;
  let saving=false;
  let playlist;
  let catalogRevision=0;
  let disposed=false;
  let batch=null;
  const trackIdsByFile=new WeakMap();
  const deckListeners=new AbortController();
  const waveTargets=Object.values(decks).map(deck=>[deck,deck.ui('wave').parentElement]);

  function canReorder(){return !sort&&!selectedKeys.length&&!saving;}
  function reflectDeckAssignments(track){
    let inDeck=false;
    for(const deck of Object.values(decks)){
      const loaded=trackIdsByFile.get(deck.currentFile())===track.item.id;
      track.row.querySelector('[data-deck="'+deck.id+'"]').classList.toggle('active',loaded);
      inDeck ||= loaded;
    }
    track.row.classList.toggle('is-loaded',inDeck);
  }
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
  function rememberAnalysis(track,value,quiet=false){
    const {item}=track;
    if(!track.analysis){
      const result={
        bpm:value.bpm??null,musicalKey:value.musicalKey??null,offset:value.offset??0,
        source:value.bpm?'auto':'',keyAnalyzed:true,
      };
      track.analysis=result;
      saveCatalogAnalysis(item,result);
      const visible=tracks.find(entry=>entry.item.id===item.id&&entry.item.audioRevision===item.audioRevision);
      if(!disposed&&visible&&(!visible.analysis||visible===track)){
        visible.analysis=result;
        renderAnalysis(visible);
        publishKeyValues();
        refreshList();
      }
    }
    if(disposed||!canSaveAnalysis||track.saved||!item.audioFileId||!item.audioRevision)return true;
    if(track.savePending)return track.savePending;
    const {bpm,musicalKey,offset}=track.analysis;
    track.savePending=fetch('/api/audio/dj-analysis',{
      method:'PUT',
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify({audioFileId:item.audioFileId,audioRevision:item.audioRevision,bpm,musicalKey,offset}),
    }).then(response=>{
      if(!response.ok)throw Error('DJ analysis could not be saved');
      track.saved=true;
      return true;
    }).catch(()=>{
      if(!quiet&&!disposed)notice('Не удалось сохранить анализ на сервере.');
      return false;
    }).finally(()=>{track.savePending=null;});
    return track.savePending;
  }
  async function fetchAudio(item,signal){
    const source=item.audioFileId?'/api/audio/dj-track/'+encodeURIComponent(item.audioFileId)+
      (item.audioRevision?'?'+new URLSearchParams({revision:item.audioRevision}):''):item.audioUrl;
    const response=await fetch(source,{signal});
    if(!response.ok)throw Error('audio download failed');
    return response;
  }
  async function readForAnalysis(track,signal){
    if(track.file)return track.file.size<=MAX_ANALYSIS_BYTES?track.file.arrayBuffer():null;
    const response=await fetchAudio(track.item,signal);
    if(!response.body)return null;
    const reader=response.body.getReader();
    const chunks=[];
    let size=0;
    try{
      while(true){
        const {done,value}=await reader.read();
        if(done)return new Blob(chunks).arrayBuffer();
        size+=value.byteLength;
        if(size>MAX_ANALYSIS_BYTES){await reader.cancel();return null;}
        chunks.push(value);
      }
    }finally{reader.releaseLock();}
  }
  async function analyzeLibrary(){
    if(batch){batch.abort();return;}
    const pending=tracks.filter(track=>!track.analysis||
      (canSaveAnalysis&&!track.saved&&track.item.audioFileId&&track.item.audioRevision));
    if(!pending.length){analysisStatus.textContent='Анализ библиотеки уже готов.';return;}
    const request=batch=new AbortController();
    const {signal}=request;
    analyzeButton.textContent='Остановить анализ';
    let completed=0,failed=0;
    const report=message=>{
      if(batch!==request)return;
      analysisStatus.textContent=message+': '+completed+'/'+pending.length+(failed?' · не обработано: '+failed:'');
    };
    report('Анализ');
    try{
      for(const track of pending){
        if(signal.aborted)break;
        try{
          let result=track.analysis;
          if(!result){
            const bytes=await readForAnalysis(track,signal);
            signal.throwIfAborted();
            if(bytes){
              const decoded=await deckAudioContext().decodeAudioData(bytes);
              result=await analyzeDecoded(decoded,null,signal);
            }
          }
          signal.throwIfAborted();
          if(!result||!await rememberAnalysis(track,result,true))failed++;
        }catch{
          if(signal.aborted)break;
          failed++;
        }
        completed++;
        report('Анализ');
      }
    }finally{
      if(batch===request){
        if(!disposed){
          analyzeButton.textContent='Анализировать библиотеку';
          report(signal.aborted?'Анализ остановлен':'Анализ завершён');
        }
        batch=null;
      }
    }
  }
  analyzeButton.onclick=analyzeLibrary;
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
    if(!playlist)return;
    const revision=catalogRevision;
    saving=true;
    try{
      await saveOrder(playlist,tracks.map(({item})=>item.id));
    }catch{
      if(!disposed&&revision===catalogRevision){
        tracks.splice(0,tracks.length,...previous);
        refreshList();
        notice('Не удалось сохранить порядок треков.');
      }
    }finally{
      if(revision===catalogRevision)saving=false;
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
    if(button.disabled)return;
    button.disabled=true;
    try{
      const {item}=track;
      const source=track.file??(async (signal,report)=>{
        const response=await fetchAudio(item,signal);
        const total=response.headers.get('Content-Encoding')?0:Number(response.headers.get('Content-Length'));
        const type=response.headers.get('Content-Type')||'application/octet-stream';
        let received=0;
        const stream=response.body?.pipeThrough(new TransformStream({
          transform(chunk,controller){
            received+=chunk.byteLength;
            report(received,total);
            controller.enqueue(chunk);
          },
        }));
        const blob=stream?await new Response(stream,{headers:{'Content-Type':type}}).blob():await response.blob();
        signal.throwIfAborted();
        track.file=new File([blob],item.title+'.audio',{type:blob.type});
        trackIdsByFile.set(track.file,item.id);
        return track.file;
      });
      await deck.loadFile(source,{
        ...item,analysis:track.analysis,parseKey,
        onAnalysis:result=>rememberAnalysis(track,result),
      });
    }finally{
      button.disabled=false;
    }
  }
  function showCatalog(items,savingEnabled,nextPlaylist){
    playlist=nextPlaylist;
    catalogRevision++;
    saving=false;
    batch?.abort();
    batch=null;
    analyzeButton.textContent='Анализировать библиотеку';
    analysisStatus.textContent='';
    if(savingEnabled!==undefined)canSaveAnalysis=savingEnabled;
    endDrag();
    rows.replaceChildren();
    tracks.length=0;
    for(const item of items){
      const track=makeRow(item);
      tracks.push(track);
      reflectDeckAssignments(track);
    }
    rows.scrollTop=0;
    publishKeyValues();
    refreshList();
    empty.hidden=tracks.length>0;
    analysisControls.hidden=!tracks.length;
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
    let previous;
    deck.audio.addEventListener('loadedmetadata',()=>{
      const current=trackIdsByFile.get(deck.currentFile());
      if(previous===current)return;
      for(const track of tracks)if(track.item.id===current||track.item.id===previous)reflectDeckAssignments(track);
      previous=current;
    },{signal:deckListeners.signal});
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
    dispose(){disposed=true;batch?.abort();deckListeners.abort();endDrag();},
  };
}
