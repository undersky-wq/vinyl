const floorDb = -48;
const position = db => Math.min(100, Math.max(0, (db-floorDb) / -floorDb * 100));

export function createLevelMeter(deck) {
  const element = document.createElement('div');
  element.className = 'level-meter meter-'+deck.id;
  element.setAttribute('role','meter');
  element.setAttribute('aria-label','Пиковый уровень деки '+deck.id+' до фейдера');
  element.setAttribute('aria-valuemin',floorDb);
  element.setAttribute('aria-valuemax',0);
  element.title = 'Пик после GAIN и EQ, до фейдера. Красный индикатор загорается при 0 dBFS.';
  element.innerHTML = '<span class="meter-unit">dBFS</span><div class="meter-scale"><div class="meter-rail"><i class="meter-mask"></i><i class="peak-mark"></i></div></div><span class="peak-value">−∞</span>';
  const scale = element.querySelector('.meter-scale'), mask = element.querySelector('.meter-mask');
  const mark = element.querySelector('.peak-mark'), readout = element.querySelector('.peak-value');
  const segments=Array.from({length:24},(_,index)=>{
    const segment=document.createElement('span');
    segment.className='meter-segment';
    if(index>=22)segment.classList.add('hot');
    else if(index>=18)segment.classList.add('warm');
    mask.before(segment);
    return segment;
  });
  mask.remove();
  for (const db of [0,-6,-12,-24,-48]) {
    const tick = document.createElement('span');
    tick.textContent = db; tick.className='meter-tick'; tick.style.bottom=position(db)+'%';
    scale.append(tick);
  }

  let splitter, analysers, samples, last=-Infinity, level=floorDb, peak=floorDb, holdUntil=0, clipUntil=0;
  function update(now) {
    if(now-last<28)return;
    const elapsed=Math.min(2,(now-last)/1000);
    last=now;
    if(!splitter && deck.audio.channel){
      const context=deck.audio.context;
      splitter=context.createChannelSplitter(2);
      deck.audio.channel.postEq.connect(splitter);
      analysers=[0,1].map(ch=>{
        const analyser=context.createAnalyser();
        analyser.fftSize=2048;
        splitter.connect(analyser,ch);
        return analyser;
      });
      samples=new Float32Array(analysers[0].fftSize);
    }
    let amplitude=0;
    if(analysers && deck.audio.context.state==='running'){
      for(const analyser of analysers){
        analyser.getFloatTimeDomainData(samples);
        for(const sample of samples)amplitude=Math.max(amplitude,Math.abs(sample));
      }
    }
    const db=Math.max(floorDb,20*Math.log10(amplitude));
    level=Math.max(db,level-elapsed*36);
    if(db>=peak){peak=db;holdUntil=now+650;}
    else if(now>holdUntil)peak=Math.max(db,peak-elapsed*28);
    if(amplitude>=1)clipUntil=now+1000;
    element.classList.toggle('overload',now<clipUntil);
    const lit=Math.ceil(position(level)*segments.length/100);
    segments.forEach((segment,index)=>segment.classList.toggle('lit',index<lit));
    mark.style.bottom=position(peak)+'%';mark.hidden=peak<=floorDb;
    const label=peak<=floorDb?'−∞':peak.toFixed(1);
    if(readout.textContent!==label)readout.textContent=label;
    element.setAttribute('aria-valuenow',Math.min(0,level).toFixed(1));
    element.setAttribute('aria-valuetext',label+' dBFS');
  }
  function dispose(){
    if(splitter){deck.audio.channel.postEq.disconnect(splitter);splitter.disconnect();}
  }
  return {element,update,dispose};
}
