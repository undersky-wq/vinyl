import {channelStrip} from './mixer.mjs?v=standard-eq';
import {createDeck} from './deck.mjs?v=local-picker';
import {PhaseSync} from './phase-sync.mjs?v=loop-key-lock';
import {createPhaseStrip, updatePhaseStrips} from './phase-strip.mjs?v=key-lock-only';
import {connectLibrary} from './library.mjs?v=compact-mobile-rows';
import {installDjLanguage} from './language.mjs?v=local-library-files';
import {installDjPopups} from './popups.mjs?v=grid-buttons';
import {installDjRecorder} from './recorder.mjs?v=standard-eq';
export function mountDj(root, libraryRoot, metadata){
const $=id=>root.querySelector('#'+id);
const state={noticeTimer:0,activeDeck:'A'};
const localDrop=new AbortController();
const dropListeners={signal:localDrop.signal};
const isFileDrag=event=>event.dataTransfer?.types.includes('Files');
function notice(message){$('notice').textContent=message;$('notice').hidden=false;clearTimeout(state.noticeTimer);state.noticeTimer=setTimeout(()=>$('notice').hidden=true,6500);}
const first=root.querySelector('.deck'),second=first.cloneNode(true);first.after(second);$('audio').remove();
const decks={};
const signalsmithPreview=globalThis.isSecureContext
  && new URLSearchParams(location.search).get('keylock')!=='legacy';
for(const [id,root]of [['A',first],['B',second]]){
  root.id='deck-'+id;root.dataset.deck=id;root.setAttribute('aria-label','Дека '+id);
  for(const el of root.querySelectorAll('[id]')){el.dataset.control=el.id;el.id=id+'-'+el.id;}
  for(const label of root.querySelectorAll('label[for]'))label.htmlFor=id+'-'+label.htmlFor;
  root.querySelector('.shortcut').textContent='Пробел — выбранная дека';
  const deck=createDeck(root,id,message=>notice('Дека '+id+': '+message),metadata.loadSettings,metadata.parseKey,metadata.localPreview,signalsmithPreview);decks[id]=deck;
  const identity=root.querySelector('.deck-track-identity');
  const fileTarget=document.createElement('button');
  fileTarget.type='button';fileTarget.className='deck-file-target';fileTarget.textContent=id;
  fileTarget.classList.toggle('is-local-preview',!!(metadata.localPreview||metadata.guest));
  fileTarget.setAttribute('aria-label','Открыть файл, дека '+id);
  fileTarget.setAttribute('data-site-tooltip','Двойное нажатие: открыть файл');
  const input=deck.ui('files');input.tabIndex=-1;
  let lastTap=null;
  fileTarget.onclick=event=>{
    const now=performance.now();
    if(event.detail===0||(lastTap!==null&&now-lastTap<=350)){lastTap=null;input.click();}
    else lastTap=now;
  };
  identity.prepend(fileTarget,input);
  const emptyWavePicker=document.createElement('button');
  emptyWavePicker.type='button';
  emptyWavePicker.className='wave-empty-file-picker';
  emptyWavePicker.setAttribute('aria-label','Открыть файл, дека '+id);
  emptyWavePicker.onclick=()=>input.click();
  deck.ui('wave').parentElement.append(emptyWavePicker);
  root.addEventListener('pointerdown',()=>selectDeck(id));root.addEventListener('focusin',()=>selectDeck(id));
  root.addEventListener('dragover',event=>{
    if(!isFileDrag(event))return;
    event.preventDefault();
    event.dataTransfer.dropEffect='copy';
    root.classList.add('is-local-drop-target');
  },dropListeners);
  root.addEventListener('dragleave',event=>{
    if(!root.contains(event.relatedTarget))root.classList.remove('is-local-drop-target');
  },dropListeners);
  root.addEventListener('drop',event=>{
    if(!isFileDrag(event))return;
    event.preventDefault();
    root.classList.remove('is-local-drop-target');
    selectDeck(id);
    void deck.loadLocalFiles(event.dataTransfer.files);
  },dropListeners);
}
window.addEventListener('dragover',event=>{
  if(!isFileDrag(event)||event.defaultPrevented)return;
  event.preventDefault();
  event.dataTransfer.dropEffect='none';
},dropListeners);
window.addEventListener('drop',event=>{
  if(!isFileDrag(event))return;
  event.preventDefault();
  for(const deck of Object.values(decks))deck.root.classList.remove('is-local-drop-target');
},dropListeners);
const mixer=document.createElement('section');mixer.className='mixer panel';mixer.setAttribute('aria-label','Микшер громкости');mixer.innerHTML='<div class="mixer-channels"></div>';
const meters=[];
const gainControls={};
for(const deck of Object.values(decks)){
  const {strip,meter}=channelStrip(deck);
  gainControls[deck.id]=strip.querySelector('.gain-control');
  deck.setVolume(1);
  mixer.querySelector('.mixer-channels').append(strip);
  strip.addEventListener('pointerdown',()=>selectDeck(deck.id));
  meters.push(meter);
}
first.after(mixer);
const mobileLayout=window.matchMedia('(max-width: 700px), (orientation: landscape) and (max-height: 550px) and (pointer: coarse)');
const crossfader=document.createElement('label');
crossfader.className='mobile-crossfader';
crossfader.innerHTML='<span aria-hidden="true">A</span><input type="range" min="0" max="100" value="50" aria-orientation="vertical" aria-label="Переход между деками A и B"><span aria-hidden="true">B</span>';
const blendInput=crossfader.querySelector('input');
function updateCrossfade(){
  const position=Number(blendInput.value)/100;
  const a=Math.min(1,2*(1-position)),b=Math.min(1,2*position);
  decks.A.audio.setCrossfade(mobileLayout.matches?a:1);
  decks.B.audio.setCrossfade(mobileLayout.matches?b:1);
  blendInput.setAttribute('aria-valuetext','A '+Math.round(a*100)+'% / B '+Math.round(b*100)+'%');
}
blendInput.addEventListener('input',updateCrossfade);
blendInput.ondblclick=()=>{blendInput.value='50';updateCrossfade();};
mobileLayout.addEventListener('change',updateCrossfade,{signal:localDrop.signal});
second.after(crossfader);
const disposeRecorder=installDjRecorder(mixer,metadata.onRecording,notice,metadata.analysisOwner?metadata.onRecordingDrafts:undefined,metadata.createRecordingEncoder);
const phaseStrips=Object.values(decks).map(deck=>createPhaseStrip(deck,mobileLayout,gainControls[deck.id]));
const mobileLane=document.createElement('div');
mobileLane.className='mobile-phase-lane';
mobileLane.innerHTML='<div class="phase-strip" aria-label="Расхождение по фазе"><span class="phase-strip-bar"></span></div><button type="button" aria-pressed="false">sync</button>';
crossfader.after(mobileLane);
const recorder=mixer.querySelector('.dj-recorder');
if(recorder){
  const placeRecorder=()=>(mobileLayout.matches?mobileLane:mixer).prepend(recorder);
  placeRecorder();
  mobileLayout.addEventListener('change',placeRecorder,{signal:localDrop.signal});
}
const mobileSync=mobileLane.querySelector(':scope > button');
const mobilePhase={strip:mobileLane.querySelector('.phase-strip'),bar:mobileLane.querySelector('.phase-strip-bar'),master:'A'};
const disposePopups=installDjPopups(root);
let masterDeck='A';
function showSync(){
  mobilePhase.master=masterDeck;
  crossfader.dataset.master=masterDeck;
  for(const {deck,setPitchLocked} of phaseStrips)setPitchLocked(phaseSync.pair?.follower===deck.id);
  for(const deck of Object.values(decks)){const active=phaseSync.pair?.follower===deck.id;deck.ui('sync').classList.toggle('active',active);deck.ui('sync').setAttribute('aria-pressed',String(active));deck.ui('master').classList.toggle('active',deck.id===masterDeck);deck.ui('master').setAttribute('aria-pressed',String(deck.id===masterDeck));deck.ui('sync-status').textContent=active?'SYNC → '+masterDeck+' · виниловый темп':deck.id===masterDeck?'MASTER · ведущая дека':'SYNC → дека '+masterDeck;}
  mobileSync.setAttribute('aria-pressed',String(phaseSync.pair?.master===masterDeck));
}
const phaseSync=new PhaseSync(decks,notice,pair=>{if(pair)masterDeck=pair.master;showSync();});
for(const deck of Object.values(decks))deck.bindSync(phaseSync);
function setMaster(id){masterDeck=id;showSync();}
function selectMobileMaster(){
  if(!mobileLayout.matches)return;
  const value=Number(blendInput.value),next=value===50?masterDeck:value<50?'A':'B';
  if(next===masterDeck)return;
  void phaseSync.disable();
  setMaster(next);
}
blendInput.addEventListener('input',selectMobileMaster);
mobileLayout.addEventListener('change',selectMobileMaster,{signal:localDrop.signal});
mobileSync.onclick=()=>phaseSync.toggle(masterDeck==='A'?'B':'A',masterDeck);
for(const deck of Object.values(decks)){deck.ui('master').onclick=async()=>{if(phaseSync.pair)await phaseSync.disable();setMaster(deck.id);};deck.ui('sync').onclick=async()=>{const reference=masterDeck===deck.id?(deck.id==='A'?'B':'A'):masterDeck;await phaseSync.toggle(deck.id,reference);showSync();};}
setMaster('A');
updateCrossfade();
function selectDeck(id){state.activeDeck=id;for(const deck of Object.values(decks))deck.root.classList.toggle('selected',deck.id===id);$('active-deck').textContent='ПРОБЕЛ → ДЕКА '+id;}
selectDeck('A');
root.addEventListener('keydown',e=>{if(e.code==='Space'&&!/INPUT|BUTTON|TEXTAREA|SELECT/.test(e.target.tagName)){e.preventDefault();decks[state.activeDeck].toggle();}});
const repaint=()=>Object.values(decks).forEach(d=>d.drawWave(true));
const layout=new ResizeObserver(repaint);layout.observe(root.querySelector('.workspace'));
const theme=new MutationObserver(repaint);
theme.observe(document.documentElement,{attributes:true,attributeFilter:['data-shelf-theme']});
const library=connectLibrary(libraryRoot,decks,notice,{
  ...metadata,
  beforeLocalPicker:()=>Object.values(decks).forEach(deck=>deck.settleFilePicker()),
  refreshTrack:async (trackId,playlist,signal)=>{
    const data=await requestCatalog(playlist,signal);
    return data.tracks.find(track=>track.id===trackId);
  },
});
const language=installDjLanguage(root);
const libraryLanguage=installDjLanguage(libraryRoot);
const libraryStatus=libraryRoot.querySelector('#library-empty');
let catalogRequest;
let playlist;
let styles=[];
async function requestCatalog(playlist,signal){
  const params=new URLSearchParams();
  if(playlist)params.set('playlist',playlist);
  const response=await fetch('/dj-catalog?'+params,{signal});
  const data=await response.json();
  if(!response.ok)throw Error(data.error);
  return data;
}
async function setPlaylist(nextPlaylist,refresh=false){
  if(metadata.localPreview){
    libraryStatus.textContent='Локальный режим: дважды нажми A или B, чтобы открыть файл. Для медиатеки нужен вход.';
    return;
  }
  if(!refresh&&catalogRequest&&nextPlaylist===playlist)return;
  catalogRequest?.abort();
  const {signal}=catalogRequest=new AbortController();
  playlist=nextPlaylist;
  libraryStatus.textContent=playlist?'Загружаем плейлист…':'Загружаем коллекцию…';
  library.showCatalog([],undefined,playlist);
  library.filterStyles(playlist?[]:styles);
  try{
    const data=await requestCatalog(playlist,signal);
    if(signal.aborted)return;
    libraryStatus.textContent='В этом списке нет треков с аудио.';
    library.showCatalog(data.tracks,data.canSaveAnalysis===true,playlist);
  }catch(error){
    if(!signal.aborted){
      libraryStatus.textContent=error.message||'Не удалось загрузить коллекцию.';
    }
  }
}
let frame;
function tick(now){
  for(const deck of Object.values(decks))deck.tick(now);
  for(const meter of meters)meter.update(now);
  phaseSync.update(now);
  updatePhaseStrips(phaseStrips,mobileLayout.matches?mobilePhase:null);
  frame=requestAnimationFrame(tick);
}
frame=requestAnimationFrame(tick);
return {
  setLanguage(locale){language.setLanguage(locale);libraryLanguage.setLanguage(locale);},
  search:library.search,
  setTrackFilter:library.setTrackFilter,
  setPlaylist,
  filterStyles(values){styles=values;if(!playlist)library.filterStyles(values);},
  dispose(){
    localDrop.abort();
    cancelAnimationFrame(frame);
    clearTimeout(state.noticeTimer);
    catalogRequest?.abort();
    layout.disconnect();
    theme.disconnect();
    disposePopups();
    for(const strip of phaseStrips)strip.dispose();
    disposeRecorder();
    language.dispose();
    libraryLanguage.dispose();
    library.dispose();
    for(const meter of meters)meter.dispose();
    for(const deck of Object.values(decks))deck.dispose();
  },
};
}
