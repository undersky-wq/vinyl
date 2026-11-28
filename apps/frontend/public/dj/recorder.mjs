import {deckAudioContext,mixOutput} from './audio-context.mjs';

const formats=['audio/webm;codecs=opus','audio/mp4','audio/ogg;codecs=opus'];
const extensions={'audio/webm':'webm','audio/mp4':'m4a','audio/ogg':'ogg','audio/mpeg':'mp3'};

export function installDjRecorder(mixer,onRecording,notice){
  if(!onRecording)return ()=>{};
  const controls=document.createElement('div');
  controls.className='dj-recorder';
  const button=document.createElement('button');
  button.type='button';
  button.className='dj-record-button';
  const clock=document.createElement('output');
  clock.hidden=true;
  const review=document.createElement('button');
  review.type='button';
  review.className='dj-record-review';
  review.textContent='Открыть запись';
  review.hidden=true;
  controls.append(button,clock,review);
  mixer.append(controls);

  let active,latest,disposed=false;
  const label=value=>{
    button.setAttribute('aria-label',value);
    button.setAttribute('data-site-tooltip',value);
  };
  label('Начать запись сета');
  function release(take){
    clearInterval(take.timer);
    take.source.disconnect(take.destination);
    for(const track of take.destination.stream.getTracks())track.stop();
  }
  function finish(take){
    if(active!==take)return;
    release(take);
    active=null;
    button.disabled=false;
    controls.removeAttribute('data-recording');
    label('Начать запись сета');
    clock.hidden=true;
  }
  review.onclick=()=>{if(latest)onRecording(latest);};
  button.onclick=async ()=>{
    if(active){
      button.disabled=true;
      active.recorder.stop();
      return;
    }
    button.disabled=true;
    try{
      if(typeof MediaRecorder==='undefined')throw Error('Unavailable');
      const context=deckAudioContext();
      await context.resume();
      if(disposed)return;
      const destination=context.createMediaStreamDestination();
      const type=formats.find(format=>MediaRecorder.isTypeSupported(format));
      let recorder;
      try{
        recorder=new MediaRecorder(destination.stream,{...(type?{mimeType:type}:{}),audioBitsPerSecond:192000});
      }catch(error){
        for(const track of destination.stream.getTracks())track.stop();
        throw error;
      }
      const source=mixOutput(context);
      source.connect(destination);
      const take=active={recorder,destination,source,chunks:[]};
      recorder.ondataavailable=event=>{if(event.data.size)take.chunks.push(event.data);};
      recorder.onerror=()=>{
        finish(take);
        if(!disposed)notice('Ошибка записи сета.');
      };
      recorder.onstop=()=>{
        if(active!==take)return;
        finish(take);
        if(disposed)return;
        const mime=(recorder.mimeType||take.chunks[0]?.type||'audio/webm').split(';')[0];
        const extension=extensions[mime]||'webm';
        if(!take.chunks.length){notice('Запись пуста.');return;}
        const stamp=new Date().toISOString().replace(/[:.]/g,'-').slice(0,19);
        latest=new File(take.chunks,'DJ set '+stamp+'.'+extension,{type:mime});
        review.hidden=false;
        onRecording(latest);
      };
      recorder.start(1000);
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
      if(active)finish(active);
      button.disabled=false;
      if(!disposed)notice('Не удалось начать запись сета.');
    }
  };
  return ()=>{
    disposed=true;
    if(active){
      const {recorder}=active;
      if(recorder.state!=='inactive')recorder.stop();
      finish(active);
    }
    latest=null;
  };
}
