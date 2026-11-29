import {createLevelMeter} from './level-meter.mjs';
const bands = ['high','mid','low'];
export const EQ_KILL=-24;
const EQ_CUT_TRAVEL=96;
const PIXELS_PER_DB=3;
export const eqLevel=db=>db<=EQ_KILL?0:10**(db/20);
export function trackGain(buffer,strength=100){
  if(!buffer||strength<=0)return 0;
  let energy=0,peak=0,count=0;
  for(let channel=0;channel<buffer.numberOfChannels;channel++){
    const samples=buffer.getChannelData(channel);
    for(let i=0;i<samples.length;i++){
      const value=samples[i];
      peak=Math.max(peak,Math.abs(value));
      if(i%8===0){energy+=value*value;count++;}
    }
  }
  if(!peak||!energy)return 0;
  const target=-18-10*Math.log10(energy/count);
  const headroom=-1-20*Math.log10(peak);
  const gain=Math.max(-12,Math.min(12,Math.floor(2*Math.min(target,headroom))/2));
  return gain*strength/100;
}
export function createChannel(context, output, settings, inputLevel = 1) {
  const input = context.createGain();
  const postEq=context.createGain();
  input.gain.value = inputLevel;
  postEq.connect(output);
  const nodes=[input,postEq];
  function section(source,type,frequency){
    const filter=context.createBiquadFilter();
    filter.type=type;
    filter.frequency.value=frequency;
    // Web Audio expresses Q in dB for lowpass and highpass; allpass uses linear Q.
    filter.Q.value=type==='allpass'?Math.SQRT1_2:20*Math.log10(Math.SQRT1_2);
    source.connect(filter);nodes.push(filter);
    return filter;
  }
  // Two Butterworth sections per branch form a 24 dB/octave crossover.
  function split(source,frequency){
    return ['lowpass','highpass'].map(type=>section(section(source,type,frequency),type,frequency));
  }
  const upperCrossover=3200;
  const [bass,upper]=split(input,200);
  const [mid,high]=split(upper,upperCrossover);
  // Match the phase shift introduced by the upper crossover on the other branches.
  const low=section(bass,'allpass',upperCrossover);
  const filters={};
  for(const [band,source] of Object.entries({low,mid,high})){
    const level=context.createGain();
    level.gain.value=eqLevel(settings[band]);
    source.connect(level);level.connect(postEq);
    filters[band]=level;nodes.push(level);
  }
  return {input,filters,postEq,dispose(){for(const node of nodes)node.disconnect();}};
}

export function channelStrip(deck) {
  const strip = document.createElement('div');
  strip.className = 'mixer-channel';
  const title = document.createElement('strong'); title.textContent=deck.id; strip.append(title);
  const processing = document.createElement('div'); processing.className='channel-processing';
  const knobs = document.createElement('div'); knobs.className='channel-knobs';
  const meter = createLevelMeter(deck);
  if(deck.id==='A')processing.append(meter.element,knobs);
  else processing.append(knobs,meter.element);
  strip.append(processing);
  function addKnob(nameText, accessibleName, minimum, onChange) {
    const isEq=minimum===EQ_KILL;
    const label = document.createElement('label'); label.className='eq-control';
    const caption = document.createElement('span'); caption.className='eq-caption';
    const name = document.createElement('span'); name.textContent=nameText;
    const readout = document.createElement('span'); readout.className='eq-caption-value';
    readout.setAttribute('aria-hidden','true');
    caption.append(name,readout);
    const dial = document.createElement('span'); dial.className='eq-dial';
    dial.innerHTML=`<i></i>
      <svg class="eq-dial-arc" viewBox="0 0 32 32" aria-hidden="true">
        <path class="eq-boost-arc" pathLength="1" d="M16 1.5 A14.5 14.5 0 0 1 26.253 26.253"/>
        <path class="eq-cut-arc" pathLength="1" d="M16 1.5 A14.5 14.5 0 0 0 5.747 26.253"/>
      </svg>`;
    const input = document.createElement('input');
    input.type='range'; input.min=minimum; input.max=12; input.step=isEq ? .25 : .5; input.value=0;
    input.setAttribute('aria-label',accessibleName+' · дека '+deck.id);
    let displayedValue=0;
    // A quadratic cut gives more travel to fine adjustments near 0 dB.
    const cutPosition=db=>-Math.sqrt(db/EQ_KILL);
    function update(value) {
      displayedValue=Math.max(minimum,Math.min(12,value));
      input.value=String(displayedValue);
      const db=Number(input.value);
      onChange(db);
      const span=displayedValue<0?-minimum:12;
      const position=isEq&&displayedValue<0?cutPosition(displayedValue):displayedValue/span;
      dial.style.setProperty('--dj-eq-position',String(position));
      const amount=isEq&&db===EQ_KILL?'−∞':(db>0?'+':'')+db;
      readout.textContent=amount+' dB';
      input.setAttribute('aria-valuetext',readout.textContent);
    }
    const showValue=()=>label.setAttribute('data-adjusting','');
    const hideValue=()=>label.removeAttribute('data-adjusting');
    let drag;
    input.onpointerdown=e=>{
      if(e.button!==0)return;
      e.preventDefault();
      input.setAttribute('data-pointer-focus','');
      input.focus({preventScroll:true});
      input.setPointerCapture(e.pointerId);
      const position=isEq&&displayedValue<0?cutPosition(displayedValue)*EQ_CUT_TRAVEL:displayedValue*PIXELS_PER_DB;
      drag={y:e.clientY,position};
      showValue();
    };
    input.onblur=()=>{input.removeAttribute('data-pointer-focus');hideValue();};
    input.onkeydown=e=>{
      input.removeAttribute('data-pointer-focus');
      if(['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Home','End','PageUp','PageDown'].includes(e.key))showValue();
    };
    input.onkeyup=hideValue;
    input.onpointermove=e=>{
      if(!drag||!input.hasPointerCapture(e.pointerId))return;
      const position=drag.position+drag.y-e.clientY;
      const db=isEq&&position<0?EQ_KILL*(position/EQ_CUT_TRAVEL)**2:position/PIXELS_PER_DB;
      update(db);
    };
    input.onpointerup=input.onpointercancel=input.onlostpointercapture=()=>{drag=null;hideValue();};
    input.oninput=()=>update(Number(input.value));
    input.ondblclick=()=>update(0);
    if(nameText==='gain')deck.root.addEventListener('trackgain',event=>update(event.detail));
    dial.append(input);label.append(caption,dial);knobs.append(label);update(0);
    return label;
  }
  addKnob('gain','Gain',-12,db=>deck.audio.setGain(db)).classList.add('gain-control');
  for (const band of bands) {
    addKnob(band,band+' EQ',EQ_KILL,db=>deck.audio.setEq(band,db));
  }
  const volume=deck.ui('volume');
  const fader=volume.closest('.mix-controls>div'); fader.className='channel-fader';
  volume.dataset.djLabel='ГРОМКОСТЬ';
  volume.setAttribute('aria-label',volume.dataset.djLabel);
  fader.replaceChildren(volume);
  strip.append(fader);return {strip,meter};
}
