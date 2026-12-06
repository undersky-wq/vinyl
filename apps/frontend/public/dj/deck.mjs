import {waveformBands,paintSpectrum} from './spectrum.mjs';
import {trackGain} from './mixer.mjs?v=dj-auto-gain';

import {clampRate,effectiveRate,effectiveBpm,formatBpm,estimateTapBpm} from './tempo.mjs';
import {makeLoop,resizeLoop} from './beatgrid.mjs';
import {limitScrubRate,WaveHold,syncPosition,waveThrowAt} from './wave-interaction.mjs?v=vinyl-throw';
import {LoopTransport} from './loop-transport.mjs?v=key-lock-only';
import {analyses,automaticAnalyses,trackFingerprint,analyzeDecoded,MAX_ANALYSIS_BYTES,withGridCorrection} from './analysis-store.mjs?v=library-bpm';
import {deckAudioContext} from './audio-context.mjs?v=standard-eq';
const loopLengths=[1,2,4,8,16,32];
const previewTrackIds=new WeakMap();
function previewTrackId(file){
  if(!previewTrackIds.has(file)){
    const bytes=crypto.getRandomValues(new Uint32Array(2));
    previewTrackIds.set(file,'preview:'+bytes.join('-'));
  }
  return previewTrackIds.get(file);
}
export function createDeck(root,id,notice,{djAutoKeyLock=false,djAutoGain=true,djAutoGainStrength=100}={},parseMusicalKey,localPreview=false,signalsmithPreview=false){
const controls=new Map([...root.querySelectorAll('[data-control]')].map(el=>[el.dataset.control,el]));
const $=name=>controls.get(name);
const tapButton=$('bpm-tap');
const media=document.createElement('audio');media.preload='metadata';media.dataset.deck=id;root.append(media);
const audio=new LoopTransport(media,signalsmithPreview);
let syncEngine;
let activeLoad;
const trackMetadata=new WeakMap();
function showLoadProgress(percent,amount=''){
  const bar=$('wave-loading-bar');
  if(percent===null)bar.removeAttribute('aria-valuenow');
  else bar.setAttribute('aria-valuenow',String(percent));
  bar.style.setProperty('--wave-loading-progress',String((percent??0)/100));
  const label=$('wave-loading-amount');
  const text=percent===null?amount:percent+'%';
  if(label.textContent!==text)label.textContent=text;
}
function showLoadStage(label,percent=null){
  showLoadProgress(percent);
  $('wave-loading').hidden=false;
  $('wave-loading-stage').textContent=label;
}
async function loadFile(source,metadata,autoplay){
  activeLoad?.abort();
  const request=activeLoad=new AbortController();
  const {signal}=request;
  state.pendingTrack=0;
  $('bpm-original').disabled=state.index<0;
  resetTapTempo();
  tapButton.disabled=true;
  try{
    let file=source;
    if(typeof source==='function'){
      showLoadStage('Загружаем аудио…');
      const formatSize=new Intl.NumberFormat(document.documentElement.lang||undefined,{
        style:'unit',unit:'megabyte',unitDisplay:'short',maximumFractionDigits:1,
      });
      file=await source(signal,(received,total)=>{
        if(signal.aborted)return;
        if(total>0)showLoadProgress(Math.min(100,Math.floor(100*received/total)));
        else showLoadProgress(null,formatSize.format(received/1e6));
      });
    }
    signal.throwIfAborted();
    if(metadata)trackMetadata.set(file,metadata);
    let index=state.tracks.indexOf(file);
    if(index<0){index=state.tracks.length;state.tracks.push(file);}
    showLoadStage('Готовим трек…');
    await prepareTrack(index,autoplay??!audio.paused,signal);
  }catch{
    if(!signal.aborted){
      if(state.index<0){
        $('wave-placeholder').hidden=false;
        $('wave-placeholder').textContent='Не удалось загрузить трек';
      }
      notice(metadata?.title?'Не удалось загрузить аудио: '+metadata.title:'Не удалось загрузить трек');
    }
  }finally{
    if(activeLoad===request){
      activeLoad=null;
      state.pendingTrack=0;
      $('bpm-original').disabled=state.index<0;
      tapButton.disabled=state.index<0;
      $('wave-loading').hidden=true;
      refreshSpeed();
    }
  }
}
function selectTrack(index,autoplay){
  const file=state.tracks[index];
  if(file)return loadFile(file,undefined,autoplay);
}
function loadLocalFiles(files){
  const tracks=[...files].filter(file=>file.size>0&&(file.type.startsWith('audio/')||/\.(mp3|wav|ogg|opus|m4a|aac|flac|aiff?)$/i.test(file.name)));
  if(!tracks.length){
    notice('Выбери аудиофайл, например MP3 или WAV.');
    return;
  }
  const start=state.tracks.length;
  state.tracks.push(...tracks);
  renderQueue();
  return selectTrack(start);
}
function currentFile(){return state.tracks[state.index];}
function showTrackIdentity(file){
  const {title,artist,cover}=trackMetadata.get(file)??{};
  const name=title||file.name.replace(/\.[^.]+$/,'');
  const artistLabel=$('track-artist');
  const image=$('track-art');
  $('track-title').dataset.loaded='';
  $('track-title').textContent=name;
  $('mobile-track-title').textContent=name.replace(/\s*\(\d{2,3}(?:[.,]\d+)?\s*BPM\)\s*$/i,'');
  $('track-title').parentElement.title=artist?artist+' — '+name:name;
  artistLabel.textContent=artist||'';
  artistLabel.hidden=!artist;
  image.hidden=!cover;
  if(cover)image.src=cover;
  else image.removeAttribute('src');
}
let pitchLock=djAutoKeyLock;

const state={tracks:[],index:-1,objectURL:null,peaks:null,loadID:0,context:null,baseRate:1,bpm:null,bpmSource:'',trackKey:null,demoFile:null,nudge:0,gestureNudge:0,manualNudge:0,lastTick:0,pulseTimer:0,holding:false,resumeAfterHold:false,offset:0,gridManual:false,zoom:3,loop:null,loopBeats:4,lastDraw:0,view:{start:0,span:8}};
function format(t){if(!Number.isFinite(t))return '00:00';return String(Math.floor(t/60)).padStart(2,'0')+':'+String(Math.floor(t%60)).padStart(2,'0');}
function syncTransport(){
  const playing=!audio.paused&&!audio.ended;
  const play=$('play');
  play.toggleAttribute('data-playing',playing);
  const label=playing?'Пауза':'Играть';
  if(play.dataset.djLabel!==label){
    play.dataset.djLabel=label;
    play.setAttribute('aria-label',label);
  }
  $('cover').classList.toggle('playing',playing);
  $('play-state').textContent=state.index<0?'ОЖИДАНИЕ ТРЕКА':state.holding?'УДЕРЖАНИЕ WAVEFORM':playing?'ВОСПРОИЗВЕДЕНИЕ':'ПАУЗА';
}
function refreshSpeed(){
  const rate=effectiveRate(state.baseRate,state.nudge);
  const bpm=state.pendingTrack?null:effectiveBpm(state.bpm,state.baseRate,state.nudge);
  if(state.displayRate===rate&&state.displayBase===state.baseRate&&state.displayBpm===bpm&&state.displaySource===state.bpmSource)return;
  state.displayRate=rate;state.displayBase=state.baseRate;state.displayBpm=bpm;state.displaySource=state.bpmSource;
  if(Math.abs(audio.playbackRate-rate)>1e-9)audio.playbackRate=rate;
  $('bpm-current').textContent=formatBpm(bpm);
  const tempoDetail=$('bpm-current').closest('.wave-track-tempo')?.querySelector('.tempo-detail');
  if(tempoDetail){
    const change=((rate-1)*100).toFixed(2);
    tempoDetail.querySelector('.tempo-change').textContent=bpm===null?'—'
      : (Number(change)>0?'+':'')+change.replace('.',',').replace('-','−')+'%';
    tempoDetail.querySelector('.tempo-original').textContent=formatBpm(bpm===null?null:state.bpm);
  }
  const percent=(state.baseRate-1)*100;$('rate').value=percent;
  const faderPosition=50+Number($('rate').value)/16*100;
  $('rate').style.setProperty('--tempo-fill-start',Math.min(50,faderPosition)+'%');
  $('rate').style.setProperty('--tempo-fill-end',Math.max(50,faderPosition)+'%');
  $('rate-value').textContent=(percent>0?'+':'')+percent.toFixed(2).replace(/\.00$/,'')+'%';
  const bend=(rate/state.baseRate-1)*100;
  $('nudge-state').textContent=Math.abs(bend)>.05?'Подкрутка '+(bend>0?'+':'')+bend.toFixed(1)+'%':'Подкрутка: отпусти для возврата';
}
function setRate(value){state.baseRate=clampRate(value);refreshSpeed();}
function setManualRate(value){
  if(syncEngine?.pair?.follower!==id)setRate(value);
}
function showOriginalBpm(){
  $('bpm-original').value=state.bpm>0?formatBpm(state.bpm).replace(',','.'):'';
}
$('bpm-original').onblur=showOriginalBpm;
function setBpm(value,source){
  state.bpm=value;state.bpmSource=source;
  if(!$('bpm-original').matches(':focus'))showOriginalBpm();
  $('bpm-status').textContent=source==='auto'?'Оценка BPM · можно исправить':source==='manual'?'BPM задан вручную':source==='known'?'Исходный BPM трека':state.index<0?'Загрузи трек':'Определяем BPM…';
  if(state.loop){state.loop=null;syncLoop();}syncGrid();refreshSpeed();
}
function showMusicalKey(value){
  state.musicalKey=value??null;
  const label=$('musical-key');
  const key=value&&(trackMetadata.get(currentFile())?.parseKey??parseMusicalKey)?.(value);
  label.textContent=key?.label??value??'—';
  const keyLock=$('pitch');
  keyLock.style.setProperty('--harmonic-key-light',key?.light??'');
  keyLock.style.setProperty('--harmonic-key-dark',key?.dark??'');
}
function applyAnalysis(value){
  if(value.keyAnalyzed)showMusicalKey(value.musicalKey);
  if(state.loop&&state.offset!==(value.offset??0)){state.loop=null;syncLoop();}
  if(state.bpm!==value.bpm||state.bpmSource!==value.source)setBpm(value.bpm,value.source);
  state.offset=value.offset??0;state.gridManual=value.gridManual??false;syncGrid();refreshSpeed();drawWave();
  if(!value.bpm)$('bpm-status').textContent='BPM не определён · введи вручную';
}
const unsubscribeAnalysis=analyses.subscribe((key,value)=>{if(!state.pendingTrack&&key===state.trackKey)applyAnalysis(value);});
function publishCorrection(){
  if(!state.trackKey||!state.bpm)return;
  const saved=analyses.saveGrid(state.trackKey,{...analyses.get(state.trackKey),bpm:state.bpm,source:state.bpmSource,offset:state.offset,gridManual:state.gridManual});
  if(!saved)notice('Сетка применена, но браузер не сохранил её для следующего запуска.');
}
async function analyzeBpm(decoded,token,bytes,metadata){
  try{
    const fingerprint=crypto.subtle?await trackFingerprint(bytes):previewTrackId(currentFile());
    if(token!==state.loadID)return;
    const key=state.trackKey=metadata?.gridKey??fingerprint;
    if(state.bpmSource==='manual'||state.gridManual)publishCorrection();
    const hint=state.bpmSource==='known'?state.bpm:null;
    const cached=analyses.get(key)??analyses.get(fingerprint);
    if(cached){
      const initial=withGridCorrection(metadata?.analysis??cached,cached);
      if(initial.source==='manual'||initial.gridManual)analyses.saveGrid(key,initial);
      else applyAnalysis(initial);
    }
    const automatic=metadata?.analysis??await automaticAnalyses.run(fingerprint,()=>analyzeDecoded(decoded,hint));
    if(automatic)metadata?.onAnalysis?.(automatic);
    if(token!==state.loadID)return;
    if(!automatic){
      if(!state.bpm)$('bpm-status').textContent='BPM не определён · введи вручную';
      return;
    }
    const result=withGridCorrection(automatic,analyses.get(key));
    if(result===automatic)analyses.set(key,automatic);
    else analyses.saveGrid(key,result);
  }catch{if(token===state.loadID&&!state.bpm)$('bpm-status').textContent='BPM не определён · введи вручную';}
}
function setGestureNudge(value){state.gestureNudge=value;}
function clearNudge(){state.gestureNudge=0;state.manualNudge=0;state.nudge=0;clearTimeout(state.pulseTimer);refreshSpeed();}
function tick(now){
  const dt=Math.min(80,Math.max(0,now-(state.lastTick||now)));state.lastTick=now;
  const target=state.manualNudge||state.gestureNudge;
  state.nudge+=(target-state.nudge)*(1-Math.exp(-dt/65));
  if(Math.abs(state.nudge-target)<.0001)state.nudge=target;
  refreshSpeed();audio.pulse(now);drawWave();
}
function bindNudge(button,value){
  button.onpointerdown=e=>{button.setPointerCapture(e.pointerId);state.manualNudge=value;};
  button.onpointerup=button.onpointercancel=button.onlostpointercapture=()=>{state.manualNudge=0;};
  button.onkeydown=e=>{if(e.code==='Space'||e.code==='Enter'){e.preventDefault();state.manualNudge=value;}};
  button.onkeyup=()=>{state.manualNudge=0;};button.onblur=()=>{state.manualNudge=0;};
  button.onclick=e=>{if(e.detail===0){clearTimeout(state.pulseTimer);state.manualNudge=value;state.pulseTimer=setTimeout(()=>state.manualNudge=0,250);}};
}
function setVolume(value){
  audio.volume=Math.max(0,Math.min(1,value));
  const slider=$('volume');
  slider.value=audio.volume*100;
  slider.style.setProperty('--volume-filled',slider.value+'%');
}
async function play(){if(state.pendingTrack)state.nextPlaying=true;if(state.holding){state.resumeAfterHold=true;return;}if(state.index<0){notice('Сначала добавь трек или включи демо.');return;}if(state.loop&&(audio.currentTime<state.loop.start||audio.currentTime>=state.loop.end))audio.currentTime=state.loop.start;try{audio.connectOutput(state.context??=deckAudioContext());if(state.context.state==='suspended')await state.context.resume();if(!syncEngine?.resumeDeck(id))await audio.play();}catch{notice('Не удалось воспроизвести трек. Попробуй MP3 или WAV либо нажми «Играть» ещё раз.');}}
function pause(){if(state.pendingTrack)state.nextPlaying=false;state.resumeAfterHold=false;audio.pause();syncTransport();}
async function toggle(){if(state.holding){state.resumeAfterHold=!state.resumeAfterHold;return;}if(audio.paused)await play();else pause();}
function renderQueue(){const list=$('queue');list.replaceChildren();state.tracks.forEach((file,i)=>{const li=document.createElement('li');li.classList.toggle('active',i===state.index);const button=document.createElement('button'),number=document.createElement('span'),title=document.createElement('strong');number.textContent=String(i+1).padStart(2,'0');title.textContent=file.name;button.append(number,title);button.onclick=()=>selectTrack(i);if(i===state.index)button.setAttribute('aria-current','true');li.append(button);list.append(li);});$('queue-count').textContent=state.tracks.length+' в очереди';$('previous').disabled=state.index<=0;$('next').disabled=state.index>=state.tracks.length-1;}
async function prepareTrack(index,autoplay,signal){
  const file=state.tracks[index];
  const metadata=trackMetadata.get(file);
  const token=++state.loadID;
  const previousURL=state.objectURL;
  state.pendingTrack=token;state.nextPlaying=autoplay;
  $('bpm-original').disabled=true;refreshSpeed();
  state.context??=deckAudioContext();
  if(autoplay && state.context.state==='suspended')state.context.resume().catch(()=>{});
  let bytes=null,decoded=null;
  if(file.size<=MAX_ANALYSIS_BYTES){
    try{
      bytes=await file.arrayBuffer();
      if(signal.aborted)return;
      decoded=await state.context.decodeAudioData(bytes.slice(0));
    }catch{/* Unsupported decoders can still fall back to the media element. */}
  }
  const pitchReady=decoded&&await audio.preparePitch(state.context,localPreview);
  if(signal.aborted||token!==state.loadID)return;
  const startPlaying=state.nextPlaying;
  state.pendingTrack=0;
  cancelHold();state.trackKey=metadata?.gridKey??null;state.loop=null;state.offset=0;state.gridManual=false;
  state.index=index;state.peaks=null;showMusicalKey(null);
  const tempoHeading=$('bpm-current').closest('.wave-track-tempo');
  if(tempoHeading)tempoHeading.hidden=false;
  const isDemo=file===state.demoFile;
  setBpm(isDemo?120:null,isDemo?'known':'');
  state.objectURL=URL.createObjectURL(file);
  pitchLock=djAutoKeyLock;
  const initialGain=djAutoGain?trackGain(decoded,djAutoGainStrength):0;
  root.dispatchEvent(new CustomEvent('trackgain',{detail:initialGain}));
  const transition=audio.replaceTrack(state.objectURL,decoded,state.context,pitchLock,startPlaying,pitchReady);
  Promise.resolve(transition).catch(()=>{if(token===state.loadID)notice('Для воспроизведения нажми «Играть».');});
  if(previousURL)URL.revokeObjectURL(previousURL);
  clearNudge();setRate(1);syncAudioUI();
  renderLoop();
  showTrackIdentity(file);
  let correction=state.trackKey?analyses.get(state.trackKey):undefined;
  if(!decoded&&metadata?.audioFileId&&metadata.audioRevision){
    const legacy='catalog:'+metadata.audioFileId+':'+metadata.audioRevision;
    state.trackKey??=legacy;
    if(!correction){
      correction=analyses.get(legacy);
      if(state.trackKey!==legacy&&(correction?.source==='manual'||correction?.gridManual))analyses.saveGrid(state.trackKey,correction);
    }
  }
  const analysis=withGridCorrection(metadata?.analysis??correction,correction);
  if(analysis)applyAnalysis(analysis);
  $('track-detail').textContent=(file.size/1048576).toFixed(1)+' МБ · локальный файл';$('play').disabled=false;$('stop').disabled=false;$('seek').disabled=!decoded;$('seek').value=0;$('elapsed').textContent='00:00';$('duration').textContent=format(audio.duration);renderQueue();syncTransport();drawWave();
  $('bpm-original').disabled=false;

  // Limit waveform decoding memory for long DJ sets; playback still streams the file.
  if(file.size>MAX_ANALYSIS_BYTES){$('wave-placeholder').hidden=false;$('wave-placeholder').textContent='ДЛИННЫЙ ТРЕК · ПЕРЕМОТКА ДОСТУПНА';if(!state.bpm)$('bpm-status').textContent='Большой файл · введи BPM вручную';return;}
  try{
    if(!decoded)throw Error('Decoder unavailable');
    syncGrid();syncAudioUI();
    analyzeBpm(decoded,token,bytes,metadata);
    showLoadStage('Строим волну…',0);
    const peaks=await waveformBands(decoded,()=>token===state.loadID,percent=>{
      if(!signal.aborted)showLoadProgress(percent);
    });
    if(!peaks||token!==state.loadID)return;
    state.peaks=peaks;$('wave-placeholder').hidden=true;drawWave();
  }catch{if(token===state.loadID){$('wave-placeholder').hidden=false;$('wave-placeholder').textContent='ВОЛНА НЕДОСТУПНА · ПОПРОБУЙ ВОСПРОИЗВЕДЕНИЕ';if(!decoded&&!state.bpm)$('bpm-status').textContent='Не удалось декодировать трек · введи BPM вручную';}}
}
function syncGrid(){
  const usable=state.bpm>0&&Number.isFinite(audio.duration);
  $('bpm-half').disabled=!state.bpm||state.bpm/2<40;$('bpm-double').disabled=!state.bpm||state.bpm*2>300;
  for(const name of ['grid-here','grid-left','grid-right'])$(name).disabled=!usable;
  $('beat-back').disabled=$('beat-forward').disabled=!usable||audio.duration<=0;
  $('loop-toggle').disabled=!usable||!audio.buffer;
  $('grid-status').textContent=state.bpm?'Сетка '+formatBpm(state.bpm)+' BPM · сдвиг '+state.offset.toFixed(3)+' с'+(state.gridManual||state.bpmSource==='manual'?' · вручную':' · авто'):'Сетка появится после анализа BPM';
}
function syncLoop(){
  audio.setLoop(state.loop).catch(error=>{state.loop=null;notice(error.message);syncLoop();});
  renderLoop();
}
function renderLoop(){
  const loop=state.loop;
  const toggle=$('loop-toggle');
  const beats=state.loopBeats;
  const label=(loop?'Выйти из лупа':'Включить луп')+' · долей: '+beats;
  if(toggle.dataset.djLabel!==label){
    toggle.dataset.djLabel=label;
    toggle.setAttribute('aria-label',label);
    toggle.title=label;
  }
  toggle.classList.toggle('active',!!loop);
  toggle.setAttribute('aria-pressed',String(!!loop));
  $('loop-length').textContent=String(beats);
  $('loop-shorter').disabled=beats===loopLengths[0];
  $('loop-longer').disabled=beats===loopLengths.at(-1);
  syncAudioUI();
}
function syncAudioUI(){
  const unavailable=!audio.canPreservePitch;
  const keyLock=$('pitch');
  keyLock.disabled=unavailable;
  if(signalsmithPreview)keyLock.dataset.keyLockEngine=audio.usesSignalsmith?'signalsmith':state.index>=0?'fallback':'waiting';
  keyLock.setAttribute('aria-pressed',String(pitchLock&&!unavailable));
  keyLock.setAttribute('data-site-tooltip',unavailable
    ?'Браузер не запустил коррекцию тональности'
    :'Сохранять тональность при изменении темпа'+(signalsmithPreview?(audio.usesSignalsmith?' · Signalsmith':' · стандартный движок'):''));
}
function prepareSync(){
  cancelHold();
}
function activateLoop(){
  const next=makeLoop(audio.currentTime,state.bpm,state.offset,state.loopBeats,audio.duration);
  if(!next){notice('Для такого лупа недостаточно длины трека. Уменьши число долей.');return;}
  state.loop=next;syncLoop();drawWave();
}
function seekTo(value){if(state.loop){state.loop=null;syncLoop();}audio.currentTime=Math.max(0,Math.min(audio.duration||0,value));drawWave();}
function syncTo(reference){
  if(!state.bpm||!reference.originalBpm||!reference.bpm){notice('Для SYNC сначала загрузи и проанализируй оба трека.');return false;}
  const rate=reference.bpm/state.bpm;
  if(rate<.92-.00001||rate>1.08+.00001){notice('BPM не совпадёт в диапазоне ±8%. Для этих треков требуется '+((rate-1)*100).toFixed(1)+'%.');return false;}
  const target=syncPosition(audio.currentTime,state.bpm,state.offset,reference,1,audio.duration);
  if(target===null||target<0||target>=audio.duration){notice('Для совмещения долей перейди дальше от начала или конца трека.');return false;}
  cancelHold();clearNudge();setRate(rate);seekTo(target);notice('SYNC: BPM и доля совмещены с декой '+reference.id);return true;
}
function setupCanvas(canvas){
  const rect=canvas.getBoundingClientRect(),dpr=devicePixelRatio||1,w=rect.width,h=rect.height;
  if(canvas.width!==Math.round(w*dpr)||canvas.height!==Math.round(h*dpr)){canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);}
  const c=canvas.getContext('2d');c.setTransform(dpr,0,0,dpr,0,0);c.clearRect(0,0,w,h);return {c,w,h,dpr};
}
function paintPeaks(c,w,h,start,span){
  if(state.loop){c.fillStyle='#47df7460';c.fillRect((state.loop.start-start)/span*w,0,(state.loop.end-state.loop.start)/span*w,h);}
  paintSpectrum(c,w,h,start,span,audio.duration,state.peaks,state.loop);
}
function paintWaveform({c,w,h,dpr},start,span){
  if(!state.peaks?.length||!w||!h){paintPeaks(c,w,h,start,span);return;}
  const cache=state.waveCache??={canvas:document.createElement('canvas')};
  const key=[state.loadID,state.peaks.length,w,h,dpr,span,state.loop?.start,state.loop?.end].join(':');
  const tileSpan=2*span;
  if(cache.key!==key||start<cache.start||start+span>cache.start+tileSpan){
    // Keep space on both sides so playback and short reverse scrubs reuse the render.
    cache.start=Math.floor((start-span/4)/(span/2))*(span/2);
    cache.key=key;
    const width=Math.round(2*w*dpr),height=Math.round(h*dpr);
    if(cache.canvas.width!==width||cache.canvas.height!==height){cache.canvas.width=width;cache.canvas.height=height;}
    const tile=cache.canvas.getContext('2d');
    tile.setTransform(dpr,0,0,dpr,0,0);tile.clearRect(0,0,2*w,h);
    paintPeaks(tile,2*w,h,cache.start,tileSpan);
  }
  const sourceX=(start-cache.start)/tileSpan*cache.canvas.width;
  c.drawImage(cache.canvas,sourceX,0,cache.canvas.width/2,cache.canvas.height,0,0,w,h);
}
function drawWave(force=false){
  const dark=document.documentElement.dataset.shelfTheme==='dark';
  const hasTrack=state.index>=0;
  const position=audio.currentTime;
  const stamp=[state.loadID,hasTrack,state.peaks?.length,state.zoom,state.bpm,state.offset,position.toFixed(4),state.loop?.start,state.loop?.end,dark,devicePixelRatio].join(':');
  if(!force&&stamp===state.paintStamp)return;state.paintStamp=stamp;
  const duration=audio.duration||24,beat=state.bpm?60/state.bpm:.5,span=beat*64/Math.pow(2,state.zoom-1),start=Math.max(-span*.25,Math.min(duration-span*.75,position-span*.25));
  state.view={start,span};const frame=setupCanvas($('wave'));const {c,w,h}=frame;paintWaveform(frame,start,span);
  const barLine=dark?'#f4f8fcb0':'#1117';
  const beatLine=dark?'#dce9f566':'#1113';
  const playhead=dark?'#f3f3f1':'#111';
  if(state.bpm&&state.peaks){let n=Math.ceil((start-state.offset)/beat);for(let time=state.offset+n*beat;time<start+span;n++,time=state.offset+n*beat){if(time<0)continue;const x=(time-start)/span*w,bar=((n%4)+4)%4===0;c.strokeStyle=bar?barLine:beatLine;c.lineWidth=bar?1.3:1;c.beginPath();c.moveTo(x,0);c.lineTo(x,h);c.stroke();}}
  if(hasTrack){c.fillStyle=playhead;c.fillRect((position-start)/span*w,0,2,h);}
  const overview=setupCanvas($('overview')),overviewKey=[state.loadID,state.peaks?.length,overview.w,overview.h,overview.dpr,state.loop?.start,state.loop?.end].join(':');
  if(state.overviewKey!==overviewKey){state.overviewKey=overviewKey;const cached=document.createElement('canvas');cached.width=$('overview').width;cached.height=$('overview').height;const cc=cached.getContext('2d');cc.scale(overview.dpr,overview.dpr);paintPeaks(cc,overview.w,overview.h,0,duration);state.overviewCanvas=cached;}
  if(state.overviewCanvas?.width && state.overviewCanvas.height && overview.w && overview.h)overview.c.drawImage(state.overviewCanvas,0,0,overview.w,overview.h);
  if(hasTrack){
    overview.c.fillStyle=dark?'#ffffff16':'#1111';overview.c.fillRect(Math.max(0,start)/duration*overview.w,0,Math.min(span,duration)/duration*overview.w,overview.h);
    overview.c.fillStyle=playhead;overview.c.fillRect(position/duration*overview.w,0,2,overview.h);
  }
  const zoomLabel=Math.round(64/Math.pow(2,state.zoom-1))+' долей';
  if($('zoom-value').textContent!==zoomLabel)$('zoom-value').textContent=zoomLabel;
}
function changeZoom(value){state.zoom=Math.max(1,Math.min(6,value));$('zoom').value=state.zoom;drawWave();}
$('zoom').oninput=e=>changeZoom(Number(e.target.value));$('zoom-in').onclick=()=>changeZoom(state.zoom+1);$('zoom-out').onclick=()=>changeZoom(state.zoom-1);
$('wave').addEventListener('wheel',e=>{e.preventDefault();changeZoom(state.zoom+(e.deltaY<0?1:-1));},{passive:false});
const hold=new WaveHold();
let throwFrame=0;
function alignSeek(target,start=0,end=audio.duration,phaseTime=audio.currentTime){
  return syncPosition(target,state.bpm,state.offset,{
    time:phaseTime,originalBpm:state.bpm,offset:state.offset,
  },1,end,start)??target;
}
function jumpTo(position,playing=!audio.paused,phaseTime){
  if(position===null)return;
  if(throwFrame){playing=state.resumeAfterHold;endHold(false);}
  const target=Math.max(0,Math.min(audio.duration||0,position));
  seekPlayback(playing?alignSeek(target,0,audio.duration,phaseTime):target,playing,target);
}
function seekPlayback(target,playing,syncTarget=target){
  if(target===null)return;
  if(state.loop){state.loop=null;syncLoop();}
  if(!syncEngine?.jump(id,syncTarget,playing)){
    seekTo(target);if(playing&&audio.paused)play();
  }
  drawWave();
}
function jumpBeat(direction){
  if(state.holding||!(state.bpm>0)||!Number.isFinite(audio.duration)||!(audio.duration>0))return;
  const playing=!audio.paused;
  const current=audio.currentTime;
  const beat=60/state.bpm;
  const gridPosition=(current-state.offset)/beat;
  const nextBeat=direction<0?Math.ceil(gridPosition-1e-7)-1:Math.floor(gridPosition+1e-7)+1;
  const target=playing?current+direction*beat:state.offset+nextBeat*beat;
  seekPlayback(Math.max(0,Math.min(audio.duration-.00001,target)),playing);
}
function heldPosition(value){
  const loop=audio.range??state.loop;
  if(!loop)return Math.max(0,Math.min(audio.duration||0,value));
  const lastSample=loop.end-1/(audio.buffer?.sampleRate??44100);
  return Math.max(loop.start,Math.min(lastSample,value));
}
function endHold(resume){
  cancelAnimationFrame(throwFrame);throwFrame=0;
  audio.endScrub();
  state.holding=false;state.resumeAfterHold=false;root.classList.remove('wave-held');
  if(resume&&!syncEngine?.resumeHeldDeck(id,audio.currentTime)){
    audio.play().catch(()=>notice('Не удалось продолжить воспроизведение.'));
  }
  syncTransport();
}
function throwWave(position,velocity){
  const started=performance.now(),endRate=state.resumeAfterHold?audio.playbackRate:0;
  const tick=now=>{
    const {distance,velocity:speed,done}=waveThrowAt(now-started,velocity,endRate);
    const desired=position+distance,target=heldPosition(desired);
    audio.scrubTo(target,desired===target?speed:0);
    drawWave();
    if(done||desired!==target)endHold(state.resumeAfterHold&&(!!audio.range||target<audio.duration));
    else throwFrame=requestAnimationFrame(tick);
  };
  throwFrame=requestAnimationFrame(tick);
}
function finishHold(event,cancelled=false,restorePlayback=false){
  const active=hold.active;if(!active||event.pointerId!==active.pointerId)return;
  const now=performance.now();
  if(!cancelled)hold.move(event.pointerId,event.clientX,now);
  const ended=hold.finish(event.pointerId,event.clientX,now,cancelled);
  const resume=state.resumeAfterHold&&(!cancelled||restorePlayback);
  const wave=$('wave');if(wave.hasPointerCapture(event.pointerId))wave.releasePointerCapture(event.pointerId);
  cancelAnimationFrame(state.scrubFrame);state.scrubFrame=0;
  if(ended.click&&!active.regrab){
    // Keep beat phase as if the brief tap had not stopped the platter.
    const phaseTime=active.time+(now-active.now)/1000*audio.playbackRate;
    if(!state.loop){
      endHold(false);
      jumpTo(ended.target,resume,phaseTime);
    }
    else {
      const target=heldPosition(ended.target);
      audio.currentTime=resume?alignSeek(target,state.loop.start,state.loop.end,phaseTime):target;
      endHold(resume);
      drawWave();
    }
  }else{
    if(ended.moved)audio.currentTime=heldPosition(ended.target);
    if(!cancelled&&ended.moved&&Math.abs(ended.velocity)>=1.6&&audio.buffer){
      throwWave(audio.currentTime,ended.velocity);
      return;
    }
    endHold(resume);
  }
  syncTransport();
}
function startHold(){
  if(state.holding)return;
  state.resumeAfterHold=!audio.paused;state.holding=true;audio.pause();
  state.lastScrub=performance.now();
  if(state.context?.state==='suspended')state.context.resume().catch(()=>{});
  root.classList.add('wave-held');syncTransport();
}
function cancelHold(){
  if(hold.active)finishHold({pointerId:hold.active.pointerId,clientX:hold.active.x},true);
  else if(throwFrame)endHold(false);
}
function settleFilePicker(){
  clearNudge();
  if(hold.active)finishHold({pointerId:hold.active.pointerId,clientX:hold.active.x},true,true);
  else if(throwFrame)endHold(state.resumeAfterHold);
}
$('wave').onpointerdown=e=>{
  if(e.button!==0||!state.peaks||hold.active)return;
  e.preventDefault();const rect=$('wave').getBoundingClientRect();
  const regrab=!!throwFrame;
  if(regrab){cancelAnimationFrame(throwFrame);throwFrame=0;audio.endScrub();state.lastScrub=performance.now();}
  const wasPlaying=!audio.paused,time=audio.currentTime;
  hold.begin({pointerId:e.pointerId,x:e.clientX,time,view:state.view,width:rect.width,left:rect.left,playing:wasPlaying,now:performance.now()}).regrab=regrab;
  startHold();
  try{$('wave').setPointerCapture(e.pointerId);}catch{}
};
$('wave').onpointermove=e=>{
  if(!hold.active)return;
  e.preventDefault();const target=hold.move(e.pointerId,e.clientX,performance.now());
  if(target===null||!hold.active.moved)return;
  state.pendingScrub=target;
  if(!state.scrubFrame)state.scrubFrame=requestAnimationFrame(()=>{
    state.scrubFrame=0;if(!state.holding)return;
    const now=performance.now(),position=heldPosition(state.pendingScrub);
    const speed=limitScrubRate((position-audio.currentTime)/Math.max(.008,(now-state.lastScrub)/1000));
    audio.scrubTo(position,speed);state.lastScrub=now;drawWave();
  });
};
$('wave').onpointerup=e=>finishHold(e);
$('wave').onpointercancel=e=>finishHold(e,true);
$('wave').onlostpointercapture=e=>{if(hold.active)finishHold(e,true);};
const released=e=>{if(hold.active)finishHold(e);};window.addEventListener('pointerup',released);
window.addEventListener('blur',cancelHold);
const hidden=()=>{if(document.hidden)cancelHold();};document.addEventListener('visibilitychange',hidden);
$('overview').onclick=e=>{const rect=$('overview').getBoundingClientRect();jumpTo((e.clientX-rect.left)/rect.width*(audio.duration||0));};
$('loop-toggle').onclick=()=>{if(state.loop){state.loop=null;syncLoop();drawWave();}else activateLoop();};
function setLoopBeats(beats){
  if(!loopLengths.includes(beats))return false;
  if(beats===state.loopBeats)return true;
  if(state.loop){
    const active=audio.pendingLoop?audio.range:state.loop;
    const resized=resizeLoop(active,state.bpm,beats,audio.duration,audio.currentTime);
    if(!resized){
      notice('До конца трека недостаточно долей для такого лупа.');
      return false;
    }
    state.loop=resized;
  }
  state.loopBeats=beats;
  if(state.loop){syncLoop();drawWave();}
  else renderLoop();
  return true;
}
function stepLoop(direction){setLoopBeats(loopLengths[loopLengths.indexOf(state.loopBeats)+direction]);}
$('loop-shorter').onclick=()=>stepLoop(-1);
$('loop-longer').onclick=()=>stepLoop(1);
function moveGrid(offset){state.offset=offset;state.gridManual=true;state.loop=null;syncLoop();syncGrid();publishCorrection();drawWave();}
$('grid-here').onclick=()=>moveGrid(audio.currentTime);$('grid-left').onclick=()=>moveGrid(state.offset-.01);$('grid-right').onclick=()=>moveGrid(state.offset+.01);
function makeDemo(){const sr=22050,seconds=24,length=sr*seconds,buffer=new ArrayBuffer(44+length*2),v=new DataView(buffer);const text=(offset,s)=>[...s].forEach((c,i)=>v.setUint8(offset+i,c.charCodeAt()));text(0,'RIFF');v.setUint32(4,36+length*2,true);text(8,'WAVE');text(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,sr,true);v.setUint32(28,sr*2,true);v.setUint16(32,2,true);v.setUint16(34,16,true);text(36,'data');v.setUint32(40,length*2,true);
  for(let i=0;i<length;i++){const t=i/sr,beat=t%.5,hat=t%.25,step=Math.floor(t/.25),freq=[110,110,130.81,98,110,164.81,130.81,98][step%8];const kick=Math.sin(2*Math.PI*(45*beat+85*.025*(1-Math.exp(-beat/.025))))*Math.exp(-beat*22)*.55;const bass=Math.sin(2*Math.PI*freq*t)*Math.exp(-(t%.25)*13)*.19;const noise=(Math.sin(i*12.9898)*43758.5453)%1;const sample=(kick+bass+noise*Math.exp(-hat*120)*.06)*Math.min(1,t*10,(seconds-t)*6);v.setInt16(44+i*2,Math.max(-1,Math.min(1,sample))*32767,true);}
  return new File([buffer],'Airdeck — Night motion (120 BPM).wav',{type:'audio/wav'});
}
$('files').onchange=e=>{if(e.target.files.length)void loadLocalFiles(e.target.files);e.target.value='';};
$('demo').onclick=()=>{let index=state.tracks.indexOf(state.demoFile);if(index<0){state.demoFile=makeDemo();state.tracks.push(state.demoFile);index=state.tracks.length-1;}selectTrack(index,true);};
$('play').onclick=toggle;$('stop').onclick=()=>{cancelHold();pause();audio.currentTime=0;};$('previous').onclick=()=>selectTrack(state.index-1,!audio.paused);$('next').onclick=()=>selectTrack(state.index+1,!audio.paused);
$('beat-back').onclick=()=>jumpBeat(-1);
$('beat-forward').onclick=()=>jumpBeat(1);
$('rate').oninput=e=>setManualRate(1+Number(e.target.value)/100);$('volume').oninput=e=>setVolume(Number(e.target.value)/100);$('reset-rate').onclick=()=>setManualRate(1);
$('pitch').onclick=()=>{
  pitchLock=!pitchLock;
  audio.preservesPitch=pitchLock;
  syncAudioUI();
};
$('seek').oninput=e=>{if(Number.isFinite(audio.duration))jumpTo(Number(e.target.value)/100*audio.duration);};
audio.addEventListener('loadedmetadata',()=>{$('duration').textContent=format(audio.duration);$('seek').disabled=!Number.isFinite(audio.duration);syncGrid();});
audio.addEventListener('timeupdate',()=>{$('elapsed').textContent=format(audio.currentTime);$('seek').value=audio.duration?audio.currentTime/audio.duration*100:0;});
for(const event of ['play','pause','ended'])audio.addEventListener(event,syncTransport);
audio.addEventListener('ended',()=>{if(!activeLoad&&state.index+1<state.tracks.length)selectTrack(state.index+1,true);});
audio.addEventListener('error',()=>{if(state.index>=0){$('play-state').textContent='ОШИБКА ФАЙЛА';notice('Браузер не смог открыть этот аудиофайл. Выбери другой файл, например MP3 или WAV.');}});

for(const [label,step] of [['−',-.25],['+',.25]]){
  const button=document.createElement('button');
  button.type='button';
  button.textContent=label;
  button.setAttribute('aria-label',(step<0?'Уменьшить':'Увеличить')+' темп на 0,25 процентного пункта, дека '+id);
  button.onclick=()=>{
    setManualRate(1+Math.round((state.baseRate-1)*10000+step*100)/10000);
  };
  if(step<0)$('reset-rate').before(button);else $('reset-rate').after(button);
}
$('bpm-original').oninput=e=>{const value=Number(e.target.value);if(Number.isFinite(value)&&value>=40&&value<=300){setBpm(value,'manual');publishCorrection();}else{state.bpm=null;state.bpmSource='';$('bpm-status').textContent='Введи BPM от 40 до 300';syncGrid();refreshSpeed();}};
for(const [name,factor]of [['bpm-half',.5],['bpm-double',2]])$(name).onclick=()=>{if(state.bpm&&state.bpm*factor>=40&&state.bpm*factor<=300){setBpm(state.bpm*factor,'manual');publishCorrection();}};
const tapCount=$('bpm-tap-count');
const tapIntervals=[];
const tapIdle=1900;
let lastTap=null,tapTimer;
function resetTapTempo(){
  clearTimeout(tapTimer);
  tapIntervals.length=0;
  lastTap=null;
  tapCount.textContent='';
}
tapButton.onclick=event=>{
  const playing=!audio.paused;
  const rate=playing?audio.playbackRate:1;
  const time=event.timeStamp;
  const interval=lastTap?time-lastTap.time:0;
  if(!lastTap||interval>tapIdle||lastTap.playing!==playing||Math.abs(rate-lastTap.rate)>.005)resetTapTempo();
  if(lastTap){
    if(interval<140)return;
    tapIntervals.push(interval);
    if(tapIntervals.length>8)tapIntervals.shift();
  }
  lastTap={time,playing,rate};
  clearTimeout(tapTimer);
  tapTimer=setTimeout(resetTapTempo,tapIdle);
  if(tapIntervals.length<3){
    tapCount.textContent=(tapIntervals.length+1)+'/4';
    return;
  }
  const bpm=estimateTapBpm(tapIntervals,rate);
  if(bpm===null){tapCount.textContent='Нажимай в ритм';return;}
  tapCount.textContent='';
  if(!state.bpm&&!state.gridManual&&playing&&Number.isFinite(audio.currentTime)){
    state.offset=audio.currentTime;
    state.gridManual=true;
  }
  if(state.bpm!==bpm||state.bpmSource!=='manual'){
    setBpm(bpm,'manual');
    publishCorrection();
    drawWave();
  }
};
bindNudge($('nudge-down'),-.08);bindNudge($('nudge-up'),.08);
setVolume(.7);setRate(1);setBpm(null,'');renderLoop();drawWave();
return {id,root,audio,loadFile,loadLocalFiles,currentFile,seekTo,loopLengths,setLoopBeats,bindSync:engine=>{syncEngine=engine;},ui:$,play,pause,toggle,syncTo,prepareSync,syncAudioUI,isHolding:()=>state.holding,isNudging:()=>!!(state.manualNudge||state.gestureNudge||state.nudge),setRate,setManualRate,setVolume,drawWave,setGestureNudge,clearNudge,settleFilePicker,tick,getValues:()=>({rate:state.baseRate,volume:audio.volume}),
getVisualState:(clock=state.context?.currentTime??0)=>({id,loading:!!activeLoad,trackKey:state.trackKey,musicalKey:state.musicalKey,title:state.index<0?'Трек не загружен':$('track-title').textContent,duration:Number.isFinite(audio.duration)?audio.duration:0,time:audio.positionAt(clock),paused:audio.paused,rate:audio.playbackRate,bpm:effectiveBpm(state.bpm,state.baseRate,state.nudge),estimated:state.bpmSource==='auto',originalBpm:state.bpm,offset:state.offset,zoom:state.zoom,loop:state.loop,revision:state.loadID+':'+(state.peaks?.length||0),peaks:state.peaks}),
dispose(){activeLoad?.abort();activeLoad=null;++state.loadID;state.index=-1;resetTapTempo();cancelHold();cancelAnimationFrame(state.scrubFrame);window.removeEventListener('pointerup',released);window.removeEventListener('blur',cancelHold);document.removeEventListener('visibilitychange',hidden);unsubscribeAnalysis();clearNudge();audio.dispose();audio.pause();if(state.objectURL)URL.revokeObjectURL(state.objectURL);}};
}
