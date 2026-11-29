import {deckAudioContext} from './audio-context.mjs?v=standard-eq';
import {startMp3Capture} from './mp3-capture.mjs?v=standard-eq';

const preparationVisibleMs=350;

function recordingId(){
  if(typeof crypto.randomUUID==='function')return crypto.randomUUID();
  const bytes=crypto.getRandomValues(new Uint8Array(16));
  bytes[6]=(bytes[6]&0x0f)|0x40;
  bytes[8]=(bytes[8]&0x3f)|0x80;
  const hex=Array.from(bytes,byte=>byte.toString(16).padStart(2,'0')).join('');
  return [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-');
}

export function installDjRecorder(mixer,onRecording,notice,onDrafts,createEncoder){
  if(!onRecording||!createEncoder)return ()=>{};
  const controls=document.createElement('div');
  controls.className='dj-recorder';
  const button=document.createElement('button');
  button.type='button';
  button.className='dj-record-button';
  const clock=document.createElement('output');
  clock.hidden=true;
  const preparation=document.createElement('div');
  preparation.className='dj-record-preparation';
  preparation.setAttribute('role','status');
  preparation.hidden=true;
  const review=document.createElement('button');
  review.type='button';
  review.className='dj-record-review';
  review.setAttribute('aria-label','Открыть запись');
  review.setAttribute('data-site-tooltip','Открыть запись');
  review.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M7 4h7l4 4v12H7z"/><path d="M14 4v5h4M10 12v5l4-2.5z"/></svg>';
  review.hidden=true;
  controls.append(button,clock,review,preparation);
  if(onDrafts){
    const drafts=document.createElement('button');
    drafts.type='button';
    drafts.className='dj-record-drafts';
    drafts.setAttribute('aria-label','Сохранённые записи');
    drafts.setAttribute('data-site-tooltip','Сохранённые записи');
    drafts.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M3 7h6l2 2h10v10H3z"/></svg>';
    drafts.onclick=onDrafts;
    controls.append(drafts);
  }
  mixer.prepend(controls);

  let active,latest,disposed=false;
  const label=value=>{
    button.setAttribute('aria-label',value);
    button.setAttribute('data-site-tooltip',value);
  };
  label('Начать запись сета');
  function release(take){
    clearInterval(take.timer);
    take.controller.abort();
  }
  function finish(take){
    if(active!==take)return;
    release(take);
    active=null;
    button.disabled=false;
    controls.removeAttribute('data-recording');
    label('Начать запись сета');
    clock.hidden=true;
    preparation.hidden=true;
    preparation.textContent='';
  }
  review.onclick=()=>{if(latest)onRecording(latest.file,latest.id,true);};
  button.onclick=async ()=>{
    if(active){
      const take=active;
      button.disabled=true;
      label('Подготавливаем запись…');
      clearInterval(take.timer);
      clock.hidden=true;
      preparation.hidden=false;
      preparation.textContent='Подготавливаем запись…';
      const started=performance.now();
      try{
        const blob=await take.capture.stop();
        const elapsed=performance.now()-started;
        if(elapsed<preparationVisibleMs)await new Promise(resolve=>setTimeout(resolve,preparationVisibleMs-elapsed));
        if(active!==take||disposed)return;
        if(!blob.size){
          finish(take);
          notice('Запись пуста.');
          return;
        }
        const stamp=new Date().toISOString().replace(/[:.]/g,'-').slice(0,19);
        latest={id:recordingId(),file:new File([blob],'DJ set '+stamp+'.mp3',{type:'audio/mpeg'})};
        finish(take);
        review.hidden=false;
        onRecording(latest.file,latest.id,false);
      }catch{
        if(active!==take||disposed)return;
        finish(take);
        notice('Ошибка записи сета.');
      }
      return;
    }
    button.disabled=true;
    const take=active={controller:new AbortController()};
    try{
      const context=deckAudioContext();
      if(!context.audioWorklet){
        finish(take);
        notice('Для записи MP3 открой сайт по HTTPS или через localhost.');
        return;
      }
      await context.resume();
      take.controller.signal.throwIfAborted();
      take.capture=await startMp3Capture(context,createEncoder,take.controller.signal,()=>{
        if(active!==take||disposed)return;
        finish(take);
        notice('Ошибка записи сета.');
      });
      if(active!==take||disposed)return;
      const started=performance.now();
      const showTime=()=>{
        const seconds=Math.floor((performance.now()-started)/1000);
        clock.textContent=String(Math.floor(seconds/60)).padStart(2,'0')+':'+String(seconds%60).padStart(2,'0');
      };
      showTime();
      take.timer=setInterval(showTime,250);
      clock.hidden=false;
      controls.setAttribute('data-recording','');
      label('Остановить запись');
      button.disabled=false;
    }catch{
      if(active!==take||disposed)return;
      finish(take);
      notice('Не удалось начать запись сета.');
    }
  };
  return ()=>{
    disposed=true;
    if(active)finish(active);
    latest=null;
  };
}
