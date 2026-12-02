export function createPhaseStrip(deck,mobileLayout,gainControl){
  const strip=document.createElement('div');
  strip.className='phase-strip';
  const bar=document.createElement('span');
  bar.className='phase-strip-bar';
  strip.append(bar);
  const row=document.createElement('div');
  row.className='phase-controls';
  const sync=deck.ui('sync').parentElement;
  const nudge=deck.ui('nudge-down').parentElement;
  sync.classList.add('phase-sync-buttons');
  nudge.classList.add('phase-nudge-buttons');
  const leftArrow='M7 4.5 3.5 8 7 11.5 M4 8h8.5';
  const rightArrow='M9 4.5 12.5 8 9 11.5 M3.5 8H12';
  const icon=(button,path)=>{
    button.innerHTML='<svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="'+path+'"/></svg>';
  };
  icon(deck.ui('nudge-down'),leftArrow);
  icon(deck.ui('nudge-up'),rightArrow);
  icon(deck.ui('zoom-in'),'M3 8h10 M8 3v10');
  icon(deck.ui('zoom-out'),'M3 8h10');
  deck.ui('seek').hidden=true;
  row.append(sync,strip,nudge);
  const heading=deck.root.querySelector('.wave-track-heading');
  const bpm=deck.ui('bpm-current');
  const tempo=document.createElement('details');
  tempo.className='wave-track-tempo';
  tempo.hidden=true;
  const edit=document.createElement('summary');
  edit.title='Настройки BPM';
  edit.append(bpm);
  edit.onclick=event=>{
    if(!mobileLayout.matches)return;
    event.preventDefault();
    tempo.open=!tempo.open;
  };
  const settings=document.createElement('div');
  settings.className='tempo-settings';
  const currentLabel=document.createElement('label');
  currentLabel.textContent='Текущий BPM';
  const bpmInput=document.createElement('input');
  bpmInput.inputMode='decimal';
  bpmInput.setAttribute('aria-label','Текущий BPM деки '+deck.id);
  tempo.ontoggle=()=>{
    if(tempo.open)bpmInput.value=bpm.textContent;
  };
  settings.onkeydown=event=>{
    if(event.key==='Enter'&&event.target===bpmInput){
      const target=Number(bpmInput.value.trim().replace(',','.'));
      const original=deck.getVisualState().originalBpm;
      if(original>0&&Number.isFinite(target)&&target>0)deck.setManualRate(target/original);
    }else if(event.key!=='Escape'){
      return;
    }
    event.preventDefault();tempo.open=false;edit.focus();
  };
  const detail=document.createElement('small');
  detail.className='tempo-detail';
  detail.title='Изменение темпа и исходный BPM';
  const percent=document.createElement('span');
  percent.className='tempo-change';
  percent.textContent='0,00%';
  const original=document.createElement('span');
  original.className='tempo-original';
  original.textContent='—';
  detail.append(percent,original);
  edit.append(detail);
  currentLabel.append(bpmInput);
  const source=deck.ui('bpm-original').closest('.bpm-source');
  deck.ui('bpm-status').hidden=true;
  source.parentElement.hidden=true;
  settings.append(currentLabel,source);
  tempo.append(edit,settings);
  heading.append(tempo);
  const wave=deck.ui('wave').parentElement;
  const waveformRow=document.createElement('div');
  waveformRow.className='waveform-row';
  const fader=deck.ui('rate').parentElement;
  fader.classList.add('tempo-fader');
  deck.ui('rate').setAttribute('aria-orientation','vertical');
  wave.before(row,waveformRow);
  const slider=deck.ui('rate');
  const mobilePitch=document.createElement('label');
  mobilePitch.className='mobile-pitch';
  mobilePitch.innerHTML='<span>Pitch</span><output>0%</output><input type="range" min="-8" max="8" step=".05" aria-label="Изменение темпа">';
  const pitchInput=mobilePitch.querySelector('input'),pitchValue=mobilePitch.querySelector('output');
  function syncPitch(){
    const value=Number(((deck.getValues().rate-1)*100).toFixed(2));
    if(Number(pitchInput.value)!==value)pitchInput.value=String(value);
    const label=(value>0?'+':'')+value+'%';
    if(pitchValue.textContent!==label)pitchValue.textContent=label;
  }
  pitchInput.oninput=()=>{deck.setManualRate(1+Number(pitchInput.value)/100);syncPitch();};
  tempo.addEventListener('toggle',syncPitch);
  settings.prepend(mobilePitch);
  const sliderTrack=document.createElement('div');
  sliderTrack.className='tempo-slider-track';
  slider.before(sliderTrack);sliderTrack.append(slider);
  slider.ondblclick=()=>deck.setManualRate(1);
  slider.onkeydown=event=>{
    const steps={ArrowUp:-5,ArrowDown:5,ArrowLeft:-5,ArrowRight:5};
    const step=steps[event.key];
    if(step===undefined)return;
    event.preventDefault();
    deck.setManualRate(1+(Math.round(Number(slider.value)*100)+step)/10000);
  };
  const pitchControls=[slider,pitchInput,bpmInput,...fader.querySelectorAll('button')];
  const setPitchLocked=locked=>{
    for(const control of pitchControls)control.disabled=locked;
  };
  waveformRow.append(wave,fader);
  const zoomButtons=document.createElement('div');
  zoomButtons.className='wave-zoom-buttons';
  zoomButtons.append(deck.ui('zoom-in'),deck.ui('zoom-out'));
  wave.append(zoomButtons);
  deck.ui('zoom').closest('.wave-toolbar').hidden=true;
  const playbackRow=document.createElement('div');
  playbackRow.className='wave-playback-row';
  const transport=deck.ui('play').parentElement;
  for(const control of ['previous','stop','next'])deck.ui(control).hidden=true;
  const loop=deck.ui('loop-toggle').parentElement;
  const grid=deck.ui('grid-here').closest('.grid-editor');
  const overview=deck.ui('overview');
  const overviewRow=document.createElement('div');
  overviewRow.className='wave-overview-row';
  const key=deck.ui('musical-key');
  const keyLock=deck.ui('pitch');
  keyLock.replaceChildren(key);
  overview.before(overviewRow);
  const rewind=document.createElement('button');
  rewind.type='button';
  rewind.className='track-rewind';
  icon(rewind,leftArrow);
  rewind.setAttribute('aria-label','В начало трека, дека '+deck.id);
  rewind.title='В начало трека';
  rewind.onclick=()=>deck.seekTo(0);
  const gain=document.createElement('div');
  gain.className='mobile-deck-gain';
  const gainHome=gainControl.parentElement;
  const placeGain=()=>(mobileLayout.matches?gain:gainHome).prepend(gainControl);
  placeGain();
  mobileLayout.addEventListener('change',placeGain);
  overviewRow.append(rewind,gain,overview,keyLock);
  const landscape=window.matchMedia('(orientation: landscape) and (max-height: 550px) and (pointer: coarse)');
  const placeNudge=()=>{
    if(landscape.matches)keyLock.before(nudge);
    else row.append(nudge);
  };
  placeNudge();
  landscape.addEventListener('change',placeNudge);
  const time=deck.ui('elapsed').parentElement;
  const body=document.createElement('div');
  body.className='wave-deck-layout';
  function allowDoubleTap(button,action,expand){
    let pending=null;
    button.onclick=event=>{
      if(event.altKey){expand();return;}
      if(!mobileLayout.matches||event.detail===0){action(event);return;}
      if(pending!==null){clearTimeout(pending);pending=null;expand();return;}
      pending=setTimeout(()=>{pending=null;action(event);},260);
    };
    return ()=>clearTimeout(pending);
  }
  const loopButton=deck.ui('loop-toggle');
  const loopPicker=document.createElement('div');
  loopPicker.className='mobile-loop-picker';
  loopPicker.id=deck.id+'-loop-lengths';
  loopPicker.setAttribute('role','group');
  loopPicker.setAttribute('aria-label','Длина лупа');
  loopPicker.hidden=true;
  loopButton.setAttribute('aria-controls',loopPicker.id);
  loopButton.setAttribute('aria-expanded','false');
  function showLoopPicker(open){
    loopPicker.hidden=!open;
    loopButton.setAttribute('aria-expanded',String(open));
    if(open)for(const option of loopPicker.children){
      option.setAttribute('aria-pressed',String(option.textContent===deck.ui('loop-length').textContent));
    }
  }
  for(const beats of deck.loopLengths){
    const option=document.createElement('button');
    option.type='button';
    option.textContent=String(beats);
    option.onclick=()=>{if(deck.setLoopBeats(beats)){showLoopPicker(false);loopButton.focus();}};
    loopPicker.append(option);
  }
  loop.addEventListener('keydown',event=>{
    if(event.key==='Escape'&&!loopPicker.hidden){event.stopPropagation();showLoopPicker(false);loopButton.focus();}
  });
  loop.append(loopPicker);
  const cancelLoop=allowDoubleTap(loopButton,loopButton.onclick,()=>showLoopPicker(loopPicker.hidden));
  waveformRow.before(body);
  body.append(waveformRow,overviewRow,time,playbackRow);
  playbackRow.append(transport,grid,loop);
  const emptyMix=deck.root.querySelector('.mix-controls');
  if(!emptyMix.children.length)emptyMix.remove();
  return {deck,strip,bar,syncPitch,setPitchLocked,dispose(){
    cancelLoop();
    mobileLayout.removeEventListener('change',placeGain);
    landscape.removeEventListener('change',placeNudge);
  }};
}

export function updatePhaseStrips(strips,mobilePhase){
  const clock=strips[0].deck.audio.context?.currentTime;
  const [a,b]=strips.map(({deck})=>deck.getVisualState(clock));
  const ready=a.originalBpm>0&&b.originalBpm>0&&!a.loading&&!b.loading&&Number.isFinite(a.time)&&Number.isFinite(b.time);
  let delta=0;
  if(ready){
    const aBeat=(a.time-a.offset)*a.originalBpm/60;
    const bBeat=(b.time-b.offset)*b.originalBpm/60;
    const difference=aBeat-bBeat;
    delta=difference-Math.round(difference);
  }
  const render=({strip,bar},phase)=>{
    strip.classList.toggle('ready',ready);
    strip.classList.toggle('aligned',ready&&Math.abs(phase)<.015);
    bar.style.left=ready?(50+Math.min(0,phase)*100)+'%':'50%';
    bar.style.width=ready?Math.abs(phase)*100+'%':'0';
    bar.style.transform=ready&&Math.abs(phase)<.015?'translateX(-50%)':'';
  };
  strips.forEach((entry,index)=>{
    render(entry,index===0?delta:-delta);
    entry.syncPitch();
    const {strip,deck}=entry;
    const tip=ready?'Фаза деки '+deck.id+' относительно другой деки. Слева — отстаёт, справа — опережает.':'Для сравнения фаз загрузи треки на обе деки';
    if(strip.dataset.djTip!==tip){strip.dataset.djTip=tip;strip.title=tip;}
  });
  if(mobilePhase)render(mobilePhase,mobilePhase.master==='A'?-delta:delta);
}
