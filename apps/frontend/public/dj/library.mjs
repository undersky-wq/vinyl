import {formatBpm} from './tempo.mjs';
import {analyses,analyzeDecoded,MAX_ANALYSIS_BYTES,readCatalogAnalysis,saveCatalogAnalysis,withGridCorrection} from './analysis-store.mjs?v=library-bpm';
import {deckAudioContext} from './audio-context.mjs?v=standard-eq';
import {readLocalTrackTags} from './local-track-tags.mjs?v=id3';

const trackOverscan=5;
const shortListLimit=40;

function trackField(className,value=''){
  const field=document.createElement('span');
  field.className=className;
  field.textContent=value;
  return field;
}

function catalogAnalysis(item){
  const result=item.analysis??readCatalogAnalysis(item);
  return result?{...result,source:result.bpm?'auto':'',keyAnalyzed:true}:null;
}

export function connectLibrary(root,decks,notice,{analysisOwner,parseKey,filterByKeys,sortByMetadata,onKeyValues,onVisibleTracks,onWindowTracks,saveOrder,refreshTrack,beforeLocalPicker}){
  const rows=root.querySelector('#library-tracks');
  const library=rows.closest('.vinyl-dj-library');
  const content=document.createElement('div');
  content.className='vinyl-dj-library-rows';
  const readRowHeight=()=>Number.parseFloat(getComputedStyle(rows).getPropertyValue('--dj-track-row-height'))||52;
  let trackRowHeight=readRowHeight();
  rows.append(content);
  const empty=root.querySelector('#library-empty');
  const analysisControls=root.querySelector('#library-analysis');
  const analyzeButton=root.querySelector('#library-analyze');
  const analysisStatus=root.querySelector('#library-analysis-status');
  const importControls=library.querySelector('.vinyl-dj-library-import');
  const tracks=[];
  const localTracks=[];
  let nextLocalId=0;
  let localTagQueue=Promise.resolve();
  let localTagFrame=0;
  let visibleTracks=[];
  let mountedTracks=[];
  let rowFrame=0;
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
  analyzeButton.after(importControls);
  analysisControls.hidden=false;
  analyzeButton.hidden=true;

  function gridKey(item){
    if(!analysisOwner||!item.id)return undefined;
    const revision=item.audioFileId&&item.audioRevision?[item.audioFileId,item.audioRevision]:[item.audioUrl];
    return 'catalog-grid-v1:'+JSON.stringify([analysisOwner,item.id,...revision]);
  }
  function trackAnalysis(track){
    return withGridCorrection(track.analysis,track.grid);
  }
  function canReorder(){return !sort&&!selectedKeys.length&&!saving;}
  function reflectDeckAssignments(track){
    if(!track.row)return;
    let inDeck=false;
    for(const deck of Object.values(decks)){
      const loaded=trackIdsByFile.get(deck.currentFile())===track.item.id;
      track.row.querySelector('[data-deck="'+deck.id+'"]').classList.toggle('active',loaded);
      inDeck ||= loaded;
    }
    track.row.classList.toggle('is-loaded',inDeck);
  }
  function renderAnalysis(track){
    const {bpm,key}=track;
    if(!bpm||!key)return;
    const analysis=trackAnalysis(track);
    bpm.textContent=formatBpm(analysis?.bpm);
    const parsed=parseKey(analysis?.musicalKey);
    key.textContent=parsed?.label??analysis?.musicalKey??'—';
    if(parsed){
      key.classList.add('harmonic-key');
      key.dataset.harmonicKey=String(parsed.order);
      key.style.setProperty('--harmonic-key-light',parsed.light);
      key.style.setProperty('--harmonic-key-dark',parsed.dark);
    }else{
      key.classList.remove('harmonic-key');
      delete key.dataset.harmonicKey;
      key.style.removeProperty('--harmonic-key-light');
      key.style.removeProperty('--harmonic-key-dark');
    }
  }
  function publishKeyValues(){
    onKeyValues(tracks.map(track=>trackAnalysis(track)?.musicalKey));
  }
  const unsubscribeGrid=analyses.subscribe((key,value)=>{
    if(value.source!=='manual'&&!value.gridManual)return;
    const track=tracks.find(entry=>entry.gridKey===key);
    if(!track)return;
    const previous=trackAnalysis(track);
    track.grid=value;
    const next=trackAnalysis(track);
    renderAnalysis(track);
    const keyChanged=next?.musicalKey!==previous?.musicalKey;
    if(keyChanged)publishKeyValues();
    if((sort?.field==='bpm'&&next?.bpm!==previous?.bpm)||(keyChanged&&(sort?.field==='key'||selectedKeys.length)))refreshList();
  });
  function rememberAnalysis(track,value,quiet=false){
    const {item}=track;
    if(!track.analysis){
      const result={
        bpm:value.bpm??null,musicalKey:value.musicalKey??null,offset:value.offset??0,
        source:value.bpm?'auto':'',keyAnalyzed:true,
      };
      track.analysis=result;
      if(!track.local)saveCatalogAnalysis(item,result);
      const visible=tracks.find(entry=>entry.item.id===item.id&&entry.item.audioRevision===item.audioRevision);
      if(!disposed&&visible&&(!visible.analysis||visible===track)){
        visible.analysis=result;
        renderAnalysis(visible);
        publishKeyValues();
        if(sort||selectedKeys.length)refreshList();
      }
    }
    if(disposed||!canSaveAnalysis||track.saved||!item.audioFileId||!item.audioRevision)return true;
    if(track.savePending)return track.savePending;
    const {bpm,musicalKey,offset}=track.analysis;
    const pending=fetch('/api/audio/dj-analysis',{
      method:'PUT',
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify({audioFileId:item.audioFileId,audioRevision:item.audioRevision,bpm,musicalKey,offset}),
    }).then(response=>{
      if(!response.ok)throw Error('DJ analysis could not be saved');
      if(track.item===item)track.saved=true;
      return true;
    }).catch(()=>{
      if(!quiet&&!disposed&&track.item===item)notice('Не удалось сохранить анализ на сервере.');
      return false;
    }).finally(()=>{if(track.savePending===pending)track.savePending=null;});
    track.savePending=pending;
    return pending;
  }
  function requestAudio(item,signal){
    const source=item.audioFileId?'/api/audio/dj-track/'+encodeURIComponent(item.audioFileId)+
      (item.audioRevision?'?'+new URLSearchParams({revision:item.audioRevision}):''):item.audioUrl;
    return fetch(source,{signal});
  }
  async function fetchAudio(track,signal){
    let item=track.item;
    let response=await requestAudio(item,signal);
    if(response.status===409&&item.audioFileId){
      await response.body?.cancel();
      if(track.item===item){
        const current=await refreshTrack(item.id,track.playlist,signal);
        signal.throwIfAborted();
        if(current&&(current.audioRevision!==item.audioRevision||current.audioFileId!==item.audioFileId)&&track.item===item){
          track.item=current;
          track.file=null;
          track.analysis=catalogAnalysis(current);
          track.gridKey=gridKey(current);
          track.grid=track.gridKey?analyses.get(track.gridKey):undefined;
          track.saved=!!current.analysis;
          track.savePending=null;
          if(!disposed&&tracks.includes(track)){
            renderAnalysis(track);
            publishKeyValues();
            refreshList();
          }
        }
      }
      if(track.item!==item){
        item=track.item;
        response=await requestAudio(item,signal);
      }
    }
    if(!response.ok){
      await response.body?.cancel();
      throw Error('audio download failed');
    }
    return {response,item};
  }
  async function readForAnalysis(track,signal){
    const {file,item:cached}=track;
    if(file)return file.size<=MAX_ANALYSIS_BYTES?{bytes:await file.arrayBuffer(),item:cached}:null;
    const {response,item}=await fetchAudio(track,signal);
    if(!response.body)return null;
    const reader=response.body.getReader();
    const chunks=[];
    let size=0;
    try{
      while(true){
        const {done,value}=await reader.read();
        if(done)return {bytes:await new Blob(chunks).arrayBuffer(),item};
        size+=value.byteLength;
        if(size>MAX_ANALYSIS_BYTES){await reader.cancel();return null;}
        chunks.push(value);
      }
    }finally{reader.releaseLock();}
  }
  function setAnalyzing(active){
    const label=active?'Остановить анализ':'Анализировать библиотеку';
    analyzeButton.toggleAttribute('data-analyzing',active);
    analyzeButton.setAttribute('aria-label',label);
    analyzeButton.setAttribute('data-site-tooltip',label);
  }
  async function analyzeLibrary(){
    if(batch){batch.abort();return;}
    const pending=tracks.filter(track=>!track.analysis||
      (canSaveAnalysis&&!track.saved&&track.item.audioFileId&&track.item.audioRevision));
    if(!pending.length){analysisStatus.textContent='Анализ библиотеки уже готов.';return;}
    const request=batch=new AbortController();
    const {signal}=request;
    setAnalyzing(true);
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
          let result=track.analysis, item=track.item;
          if(!result){
            const source=await readForAnalysis(track,signal);
            signal.throwIfAborted();
            if(source){
              item=source.item;
              result=item===track.item?track.analysis:null;
              if(!result){
                const decoded=await deckAudioContext().decodeAudioData(source.bytes);
                result=await analyzeDecoded(decoded,null,signal);
              }
            }
          }
          signal.throwIfAborted();
          if(!result||item!==track.item||!await rememberAnalysis(track,result,true))failed++;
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
          setAnalyzing(false);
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
    if(!disposed)scheduleRows();
  }
  async function moveTrack(track,target,after){
    if(track===target||track.local||target.local||!canReorder())return;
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
      await saveOrder(playlist,tracks.filter(track=>!track.local).map(({item})=>item.id));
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
  function makeTrack(item){
    const name=[item.artist,item.title].filter(Boolean).join(' — ');
    const correctionKey=gridKey(item);
    return {
      name:name.toLocaleLowerCase(),item,playlist,visibleIndex:-1,saved:!!item.analysis,
      analysis:catalogAnalysis(item),gridKey:correctionKey,grid:correctionKey?analyses.get(correctionKey):undefined,
    };
  }
  function renderTrackIdentity(track){
    const {row,sleeve,nameField,item:{artist,title,cover}}=track;
    if(!row)return;
    if(cover&&!sleeve.firstChild){
      const image=document.createElement('img');
      image.alt='';
      image.draggable=false;
      image.loading='lazy';
      image.decoding='async';
      image.src=cover;
      sleeve.append(image);
    }
    nameField.replaceChildren();
    if(artist)nameField.append(trackField('playlist-track__artist',artist));
    nameField.append(trackField('playlist-track__name',title));
    nameField.title=[artist,title].filter(Boolean).join(' — ');
    for(const button of row.querySelectorAll('button[data-deck]')){
      button.setAttribute('aria-label','Загрузить '+title+' в деку '+button.dataset.deck);
    }
  }
  function makeRow(track){
    const {item}=track;
    const duration=Number.isFinite(item.durationSec)&&item.durationSec>0
      ? Math.floor(item.durationSec/60)+':'+String(Math.floor(item.durationSec%60)).padStart(2,'0')
      : item.durationRaw||'—';
    const row=document.createElement('div');
    row.className='playlist-track';
    row.draggable=true;
    if(item.id)row.dataset.trackId=item.id;
    row.setAttribute('role','listitem');
    const sleeve=trackField('playlist-track__cover');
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
    const bpm=trackField('playlist-track__bpm');
    const key=trackField('playlist-track__key');
    const time=trackField('playlist-track__time',duration);
    const playlistControl=trackField('vinyl-dj-playlist-control');
    const actions=trackField('playlist-track__actions');
    Object.assign(track,{row,sleeve,nameField:name,number,bpm,key,playlistControl});
    renderAnalysis(track);
    for(const deck of Object.values(decks)){
      const button=document.createElement('button');
      button.type='button';
      button.textContent=deck.id;
      button.dataset.deck=deck.id;
      button.onclick=()=>loadCatalogTrack(track,deck,button);
      actions.append(button);
    }
    row.append(sleeve,grip,number,name,bpm,key,time,playlistControl,actions);
    renderTrackIdentity(track);
    row.ondragstart=event=>{
      const button=event.target.closest('button');
      if((button&&button!==grip)||!event.dataTransfer){event.preventDefault();return;}
      event.dataTransfer.effectAllowed='copyMove';
      event.dataTransfer.setData('text/plain',track.item.title);
      dragged=track;
      row.classList.add('is-dragging');
    };
    row.ondragend=endDrag;
    row.ondragover=event=>{
      if(!dragged||dragged===track||dragged.local||track.local||!canReorder())return;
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
      if(!dragged||dragged.local||track.local||!canReorder())return;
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
      const target=visibleTracks[track.visibleIndex+(after?1:-1)];
      if(target){
        void moveTrack(track,target,after);
        grip.focus({preventScroll:true});
      }
    };
    return row;
  }
  function renderWindow(force=false){
    const shortList=visibleTracks.length<=shortListLimit;
    if(shortList&&!force)return;
    const first=shortList?0:Math.max(0,Math.floor(rows.scrollTop/trackRowHeight)-trackOverscan);
    const end=shortList?visibleTracks.length:Math.ceil((rows.scrollTop+rows.clientHeight)/trackRowHeight)+trackOverscan;
    const upcoming=visibleTracks.slice(first,end);
    const wanted=new Set(upcoming);
    for(const track of mountedTracks){
      if(wanted.has(track))continue;
      // Removing the focused or dragged row during scrolling would cancel the interaction.
      if(track.visibleIndex>=0&&(track===dragged||track.row.contains(document.activeElement))){
        wanted.add(track);
        upcoming.push(track);
      }else{
        if(track.row===dropRow)clearDropRow();
        track.row.remove();
      }
    }
    upcoming.sort((a,b)=>a.visibleIndex-b.visibleIndex);
    const changed=upcoming.length!==mountedTracks.length||upcoming.some((track,index)=>track!==mountedTracks[index]);
    if(!force&&!changed)return;
    let cursor=content.firstElementChild;
    const setSize=String(visibleTracks.length);
    for(const track of upcoming){
      const row=track.row??makeRow(track);
      const index=track.visibleIndex;
      const top=index*trackRowHeight+'px';
      const number=String(index+1);
      if(row.style.top!==top)row.style.top=top;
      if(track.number.textContent!==number){track.number.textContent=number;row.setAttribute('aria-posinset',number);}
      if(row.getAttribute('aria-setsize')!==setSize)row.setAttribute('aria-setsize',setSize);
      if(row.parentElement!==content)reflectDeckAssignments(track);
      if(row===cursor)cursor=cursor.nextElementSibling;
      else content.insertBefore(row,cursor);
    }
    mountedTracks=upcoming;
    if(changed)onWindowTracks(mountedTracks.filter(track=>!track.local).map(({item,playlistControl})=>({id:item.id,playlistControl})));
  }
  function scheduleRows(){
    if(!rowFrame)rowFrame=requestAnimationFrame(()=>{rowFrame=0;renderWindow();});
  }
  function refreshList(){
    const matchingKeys=new Set(filterByKeys(tracks,selectedKeys,track=>trackAnalysis(track)?.musicalKey));
    const sorted=sortByMetadata(tracks,sort,track=>{const analysis=trackAnalysis(track);return {bpm:analysis?.bpm,key:analysis?.musicalKey};});
    const visible=[];
    for(const track of sorted){
      const matchesStyle=track.local||styles!==null&&(!styles.length||styles.some(style=>track.item.styles?.includes(style)));
      const matches=matchesStyle&&matchingKeys.has(track)&&track.name.includes(query);
      track.visibleIndex=matches?visible.length:-1;
      if(matches)visible.push(track);
    }
    visibleTracks=visible;
    content.style.height=visible.length*trackRowHeight+'px';
    renderWindow(true);
    empty.hidden=visible.length>0;
    analyzeButton.hidden=!tracks.length;
    onVisibleTracks({
      tracks:visible.map(({item})=>({id:item.id,artist:item.artist,title:item.title,cover:item.cover||''})),
      positions:visible.map((_,index)=>index*trackRowHeight),
    });
  }
  async function loadCatalogTrack(track,deck,button){
    if(button.disabled)return;
    button.disabled=true;
    try{
      if(track.local)await readTags(track);
      if(disposed)return;
      let item=track.item;
      const metadata={
        ...item,analysis:track.analysis,gridKey:track.gridKey,parseKey,
        onAnalysis:result=>item===track.item?rememberAnalysis(track,result):undefined,
      };
      const source=track.file??(async (signal,report)=>{
        const loaded=await fetchAudio(track,signal);
        const {response}=loaded;
        item=loaded.item;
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
        const file=new File([blob],item.title+'.audio',{type:blob.type});
        if(track.item===item)track.file=file;
        trackIdsByFile.set(file,item.id);
        Object.assign(metadata,item,{analysis:track.item===item?track.analysis:catalogAnalysis(item),gridKey:gridKey(item)});
        return file;
      });
      await deck.loadFile(source,metadata);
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
    setAnalyzing(false);
    analysisStatus.textContent='';
    if(savingEnabled!==undefined)canSaveAnalysis=savingEnabled;
    endDrag();
    for(const track of mountedTracks)track.visibleIndex=-1;
    tracks.length=0;
    tracks.push(...localTracks);
    for(const item of items)tracks.push(makeTrack(item));
    rows.scrollTop=0;
    publishKeyValues();
    refreshList();
  }
  function readTags(track){
    return track.tagsReady??=(async()=>{
      if(disposed||!(/\.mp3$/i.test(track.file.name)||/^audio\/(mpeg|mp3)$/i.test(track.file.type)))return;
      const tags=await readLocalTrackTags(track.file).catch(()=>null);
      if(!tags||disposed||!Object.values(tags).some(Boolean))return;
      if(tags.title)track.item.title=tags.title;
      if(tags.artist)track.item.artist=tags.artist;
      if(tags.cover)track.item.cover=URL.createObjectURL(tags.cover);
      track.name=[track.item.artist,track.item.title].filter(Boolean).join(' — ').toLocaleLowerCase();
      renderTrackIdentity(track);
      if(!localTagFrame)localTagFrame=requestAnimationFrame(()=>{localTagFrame=0;refreshList();});
    })();
  }
  function addLocalFiles(files){
    const added=[];
    for(const file of files){
      if(!file.size||!(file.type.startsWith('audio/')||/\.(mp3|wav|ogg|opus|m4a|aac|flac|aiff?)$/i.test(file.name)))continue;
      if([...localTracks,...added].some(track=>track.file.name===file.name&&track.file.size===file.size&&track.file.lastModified===file.lastModified))continue;
      const title=file.name.replace(/\.[^.]+$/,'')||file.name;
      const track={
        local:true,file,name:title.toLocaleLowerCase(),visibleIndex:-1,
        item:{id:'local-dj-'+(++nextLocalId),title,artist:'',cover:''},
      };
      trackIdsByFile.set(file,track.item.id);
      added.push(track);
    }
    if(!added.length){notice('Нет новых аудиофайлов для библиотеки.');return;}
    localTracks.unshift(...added);
    tracks.unshift(...added);
    rows.scrollTop=0;
    publishKeyValues();
    refreshList();
    for(const track of added)localTagQueue=localTagQueue.then(()=>readTags(track));
    notice('Добавлено файлов: '+added.length);
  }
  const localPicker=importControls.querySelector('#library-local-files');
  importControls.querySelector('#library-local-add').onclick=()=>{
    beforeLocalPicker?.();
    localPicker.click();
  };
  localPicker.onchange=()=>{
    if(localPicker.files.length)addLocalFiles(localPicker.files);
    localPicker.value='';
  };
  library.addEventListener('dragover',event=>{
    if(!Array.from(event.dataTransfer?.types??[]).includes('Files'))return;
    event.preventDefault();
    event.dataTransfer.dropEffect='copy';
    library.classList.add('is-file-drop-target');
  },{signal:deckListeners.signal});
  library.addEventListener('dragleave',event=>{
    if(!(event.relatedTarget instanceof Node&&library.contains(event.relatedTarget)))library.classList.remove('is-file-drop-target');
  },{signal:deckListeners.signal});
  library.addEventListener('drop',event=>{
    library.classList.remove('is-file-drop-target');
    if(!event.dataTransfer?.files.length)return;
    event.preventDefault();
    addLocalFiles(event.dataTransfer.files);
  },{signal:deckListeners.signal});
  function resizeLibrary(){
    const height=readRowHeight();
    if(height===trackRowHeight){scheduleRows();return;}
    const anchor=rows.scrollTop/trackRowHeight;
    trackRowHeight=height;
    refreshList();
    rows.scrollTop=anchor*height;
    scheduleRows();
  }
  const resizeRows=new ResizeObserver(resizeLibrary);
  resizeRows.observe(rows);
  const compactLayout=matchMedia('(max-width: 700px), (orientation: landscape) and (max-height: 550px) and (pointer: coarse)');
  compactLayout.addEventListener('change',resizeLibrary,{signal:deckListeners.signal});
  rows.addEventListener('scroll',scheduleRows,{passive:true,signal:deckListeners.signal});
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
      for(const track of mountedTracks)if(track.item.id===current||track.item.id===previous)reflectDeckAssignments(track);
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
      rows.scrollTop=0;refreshList();
    },
    dispose(){
      disposed=true;unsubscribeGrid();batch?.abort();deckListeners.abort();resizeRows.disconnect();
      cancelAnimationFrame(rowFrame);cancelAnimationFrame(localTagFrame);endDrag();
      for(const {item:{cover}} of localTracks)if(cover)URL.revokeObjectURL(cover);
    },
  };
}
