import {createChannel,eqLevel} from './mixer.mjs?v=standard-eq';
import {mixOutput} from './audio-context.mjs?v=standard-eq';
import {createScrubVoice} from './scrub.mjs?v=continuous-reader';
import {wrapLoop} from './beatgrid.mjs';
const pitchModules=new WeakMap();
export function prepareKeyLock(context,localPreview){
  if(!context.audioWorklet){
    if(localPreview&&!globalThis.isSecureContext&&typeof context.createScriptProcessor==='function'){
      return import('./key-lock-dsp.mjs?v=short-onset-protection').then(module=>module.KeyLockDsp,()=>false);
    }
    return Promise.resolve(false);
  }
  if(!pitchModules.has(context))pitchModules.set(context,context.audioWorklet.addModule(
    new URL('./key-lock-processor.mjs?v=short-onset-protection',import.meta.url),
  ).then(()=>true,()=>false));
  return pitchModules.get(context);
}
// The audio renderer, rather than UI timers or media seeking, owns every seam.
export function makeLoopBuffer(context,buffer,range){
  const begin=Math.round(range.start*buffer.sampleRate),end=Math.min(buffer.length,Math.round(range.end*buffer.sampleRate));
  if(begin<0||end<=begin)throw new Error('Некорректные границы лупа');
  const copy=context.createBuffer(buffer.numberOfChannels,end-begin,buffer.sampleRate);
  const fade=Math.min(32,Math.floor(copy.length/4));
  for(let ch=0;ch<copy.numberOfChannels;ch++){
    const out=copy.getChannelData(ch);out.set(buffer.getChannelData(ch).subarray(begin,end));
    // Sub-millisecond edge ramps suppress discontinuity clicks without overlap,
    // inserted silence, or a change to the number of samples in the loop.
    for(let i=0;i<fade;i++){const gain=i/fade;out[i]*=gain;out[out.length-1-i]*=gain;}
  }
  return copy;
}
export function makeLoopSource(context,buffer,rate,destination){
  const source=context.createBufferSource();source.buffer=buffer;source.loop=true;
  source.loopStart=0;source.loopEnd=buffer.duration;source.playbackRate.value=rate;
  source.connect(destination);return source;
}
export class LoopTransport extends EventTarget{
  constructor(media,experiment=false){super();this.experiment=experiment;this.level=media.volume;this.crossfade=1;this.inputLevel=1;this.eq={low:0,mid:0,high:0};Object.assign(this,{media,context:null,buffer:null,range:null,bufferMode:false,source:null,running:false,position:0,started:0,rate:1,generation:0,lastPulse:0});
    for(const type of ['loadedmetadata','timeupdate','play','pause','ended','error'])media.addEventListener(type,()=>{if(this.usesBuffer&&['play','pause','ended','timeupdate'].includes(type))return;this.dispatchEvent(new Event(type));});
  }
  get usesBuffer(){return this.bufferMode||!!this.range;}
  connectOutput(context){
    if(this.gain)return;
    this.context=context;
    this.gain=context.createGain();this.gain.gain.value=this.level*this.crossfade;
    this.gain.connect(mixOutput(context));
    this.channel=createChannel(context,this.gain,this.eq,this.inputLevel);
    if(context.createMediaElementSource){
      this.media.volume=1;
      this.mediaSource=context.createMediaElementSource(this.media);
      this.mediaGain=context.createGain();
      this.mediaSource.connect(this.mediaGain);this.mediaGain.connect(this.channel.input);
    }
  }
  fadeMedia(value,when=this.context.currentTime){
    if(!this.mediaGain)return;
    this.mediaGain.gain.cancelAndHoldAtTime(when);
    this.mediaGain.gain.linearRampToValueAtTime(value,when+.005);
  }
  async preparePitch(context,localPreview){
    if(this.experiment&&context.audioWorklet){
      this.experimentalSetup??=import('./signalsmith-key-lock.mjs?v=key-lock-only').then(async ({createSignalsmithKeyLock})=>{
        const engine=await createSignalsmithKeyLock(context);
        if(this.disposed){engine.dispose();return false;}
        this.experimentalPitch=engine;
        return engine;
      }).catch(()=>false);
      let timeout;
      const engine=await Promise.race([
        this.experimentalSetup,new Promise(resolve=>{timeout=setTimeout(()=>resolve(false),4000);}),
      ]).finally(()=>clearTimeout(timeout));
      if(engine)return engine;
    }
    return prepareKeyLock(context,localPreview);
  }
  replaceTrack(url,decoded,context,pitchLock,playing,pitchReady){
    this.pendingLoop=null;
    ++this.generation;this.endScrub();this.connectOutput(context);
    const when=context.currentTime+.008;
    this.stopSource(when);this.range=null;this.loopBuffer=null;this.buffer=decoded;
    this.bufferMode=!!decoded;this.running=false;this.position=0;this.started=when;this.rate=1;
    this.media.pause();this.media.src=url;this.media.load();
    if(decoded&&pitchReady&&!this.pitchNode){
      try{
        const node=pitchReady.input??(typeof pitchReady==='function'
          ?this.createPreviewPitch(context,pitchReady)
          :new AudioWorkletNode(context,'vinyl-key-lock',{
            outputChannelCount:[2],channelCount:2,channelCountMode:'explicit',
          }));
        (pitchReady.output??node).connect(this.channel.input);
        this.pitchNode=node;
      }catch{/* Keep ordinary playback if the browser cannot create the worklet. */}
    }
    this.media.playbackRate=1;this.preservesPitch=pitchLock;
    this.updatePitchRate();
    if(decoded){
      if(playing){this.running=true;this.restart(when);}
      this.dispatchEvent(new Event(playing?'play':'pause'));this.dispatchEvent(new Event('loadedmetadata'));
    }else if(playing)return this.play();
  }
  createPreviewPitch(context,Dsp){
    const node=context.createScriptProcessor(1024,2,2);
    const dsp=new Dsp(context.sampleRate);
    const params=this.previewPitchParams={rate:[1],enabled:[0]};
    const input=[null,null],output=[null,null];
    const inputs=[input],outputs=[output];
    node.onaudioprocess=({inputBuffer,outputBuffer})=>{
      for(let channel=0;channel<2;channel++){
        input[channel]=inputBuffer.getChannelData(channel);
        output[channel]=outputBuffer.getChannelData(channel);
      }
      dsp.process(inputs,outputs,params);
    };
    return node;
  }
  setGain(db){
    this.inputLevel=10**(db/20);
    if(this.channel)this.channel.input.gain.setTargetAtTime(this.inputLevel,this.context.currentTime,.015);
  }
  setEq(band,value){
    this.eq[band]=value;
    this.channel?.filters[band].gain.setTargetAtTime(eqLevel(value),this.context.currentTime,.015);
  }
  scrubTo(position,speed){
    const previous=this.currentTime;
    this.currentTime=position;
    if(!this.buffer)return;
    if(!this.scrubVoice&&Math.abs(speed)>=.035){
      const gain=this.context.createGain();
      const voice=createScrubVoice(this.context,this.buffer,previous,gain);
      if(!voice)return;
      gain.connect(this.channel.input);
      this.scrubGain=gain;this.scrubVoice=voice;
    }
    this.scrubVoice?.move(position,speed);
  }
  endScrub(){
    const gain=this.scrubGain,voice=this.scrubVoice;if(!gain)return;
    this.scrubGain=null;this.scrubVoice=null;gain.gain.setTargetAtTime(0,this.context.currentTime,.002);
    setTimeout(()=>{voice.disconnect();gain.disconnect();},24);
  }
  get src(){return this.media.src;}set src(value){this.pause();this.range=null;this.bufferMode=false;this.buffer=null;this.media.src=value;}
  load(){this.media.load();}get duration(){return this.buffer?.duration??this.media.duration;}
  get paused(){return this.usesBuffer?!this.running:this.media.paused;}
  get ended(){return this.usesBuffer?!this.range&&!this.running&&this.position>=this.duration:this.media.ended;}
  positionAt(clock){if(!this.usesBuffer)return this.media.currentTime;const time=this.position+(this.running?Math.max(0,clock-this.started)*this.rate:0);return this.range?wrapLoop(time,this.range):Math.min(this.duration,Math.max(0,time));}
  get currentTime(){return this.positionAt(this.context?.currentTime??0);}
  set currentTime(value){if(!this.usesBuffer){this.media.currentTime=value;return;}this.position=this.range?wrapLoop(value,this.range):Math.max(0,Math.min(this.duration,value));if(this.running)this.restart();this.dispatchEvent(new Event('timeupdate'));}
  get playbackRate(){return this.usesBuffer?this.rate:this.media.playbackRate;}
  set playbackRate(value){
    this.applyPendingLoop();
    if(this.usesBuffer){
      this.position=this.currentTime;this.started=Math.max(this.started,this.context.currentTime);this.rate=value;
      if(this.source)this.source.playbackRate.setValueAtTime(value,this.context.currentTime);
      if(this.pendingLoop)this.pendingLoop.when=this.started+Math.max(0,this.pendingLoop.boundary-this.position)/value;
    }else this.rate=value;
    this.media.playbackRate=value;
    this.updatePitchRate();
  }
  get volume(){return this.level;}
  set volume(value){this.level=value;this.updateVolume();}
  setCrossfade(value){this.crossfade=value;this.updateVolume();}
  updateVolume(){
    const value=this.level*this.crossfade;
    if(!this.mediaSource)this.media.volume=value;
    if(this.gain)this.gain.gain.setTargetAtTime(value,this.context.currentTime,.005);
  }
  get canPreservePitch(){return !this.usesBuffer||!!this.pitchNode;}
  get usesSignalsmith(){return !!this.experimentalPitch&&this.pitchNode===this.experimentalPitch.input;}
  get preservesPitch(){return this.canPreservePitch&&this.media.preservesPitch;}
  set preservesPitch(value){
    this.media.preservesPitch=value;
    if(this.usesSignalsmith)this.updatePitchRate();
    else if(this.previewPitchParams)this.previewPitchParams.enabled[0]=Number(value);
    else this.pitchNode?.parameters.get('enabled').setValueAtTime(Number(value),this.context.currentTime);
  }
  updatePitchRate(){
    if(this.usesSignalsmith)this.experimentalPitch.setPitch(this.playbackRate,this.media.preservesPitch);
    else if(this.previewPitchParams)this.previewPitchParams.rate[0]=this.playbackRate;
    else this.pitchNode?.parameters.get('rate').setValueAtTime(this.playbackRate,this.context.currentTime);
  }
  stopSource(when=this.context?.currentTime??0){
    const source=this.source, fade=this.voiceGain;
    this.source=null;this.voiceGain=null;
    if(!source)return;
    fade.gain.cancelAndHoldAtTime(when);fade.gain.linearRampToValueAtTime(0,when+.005);
    source.onended=()=>{source.disconnect();fade.disconnect();};source.stop(when+.005);
  }
  restart(when=this.context.currentTime){
    this.stopSource(when);this.started=when;
    const fade=this.context.createGain();this.voiceGain=fade;fade.connect(this.pitchNode??this.channel.input);
    fade.gain.setValueAtTime(0,when);fade.gain.linearRampToValueAtTime(1,when+.005);
    const source=makeLoopSource(this.context,this.range?this.loopBuffer:this.buffer,this.rate,fade);source.loop=!!this.range;this.source=source;
    const offset=this.range?((this.position-this.range.start)%this.loopBuffer.duration+this.loopBuffer.duration)%this.loopBuffer.duration:this.position;
    source.onended=()=>{if(source!==this.source||this.range||!this.running)return;this.source=null;this.voiceGain=null;source.disconnect();fade.disconnect();this.running=false;this.position=this.duration;this.dispatchEvent(new Event('ended'));};
    source.start(when,offset);
  }
  scheduleAt(position,rate,when,playing){
    if(!this.buffer||!this.context)throw Error('Дождись загрузки аудиобуфера');
    ++this.generation;
    if(!this.media.paused && !this.usesBuffer && playing && this.mediaGain){
      this.fadeMedia(0,when);
      const mediaUrl=this.media.src;
      setTimeout(()=>{if(this.usesBuffer&&this.media.src===mediaUrl)this.media.pause();},Math.max(0,when-this.context.currentTime)*1000+15);
    }else this.media.pause();
    this.bufferMode=true;this.stopSource(when);this.rate=rate;this.media.playbackRate=rate;this.updatePitchRate();
    this.position=this.range?wrapLoop(position,this.range):Math.max(0,Math.min(this.duration,position));this.started=when;this.running=playing;
    if(playing)this.restart(when);this.dispatchEvent(new Event(playing?'play':'pause'));this.dispatchEvent(new Event('timeupdate'));
  }
  async setLoop(range){
    this.pendingLoop=null;
    if(range&&this.range&&range.start===this.range.start&&range.end===this.range.end)return;
    const extending=range&&this.range&&range.start===this.range.start&&range.end>this.range.end;
    if(range&&this.running&&this.range&&!extending){
      const buffer=makeLoopBuffer(this.context,this.buffer,range);
      const clock=this.context.currentTime;
      const position=this.positionAt(clock);
      const boundary=position>=range.start&&position<range.end
        ? Math.min(range.end,this.range.end) : this.range.end;
      const when=Math.max(clock,this.started)+(boundary-position)/this.rate;
      this.pendingLoop={range:{...range,end:range.start+buffer.duration},buffer,when,boundary};
      return;
    }
    const version=++this.generation,playing=!this.paused;
    if(range){
      if(!this.buffer||!this.context)throw Error('Дождись загрузки аудиобуфера для лупа.');
      const loopBuffer=makeLoopBuffer(this.context,this.buffer,range);
      if(playing&&this.context.state!=='running'){
        await this.context.resume();
        if(version!==this.generation)return;
      }
      const when=this.context.currentTime,time=this.positionAt(when),rate=this.playbackRate;
      this.media.pause();this.range={...range,end:range.start+loopBuffer.duration};this.loopBuffer=loopBuffer;
      this.position=time>=range.start&&time<this.range.end?time:range.start;this.rate=rate;this.running=playing;
      if(playing)this.restart(when);
    }else if(this.range){
      const time=this.currentTime;
      this.stopSource();this.running=false;this.range=null;this.loopBuffer=null;this.position=time;
      if(this.bufferMode){if(playing){this.running=true;this.restart();}}
      else{this.media.currentTime=time;if(playing){await this.media.play();if(version!==this.generation)return;}}
    }
    this.dispatchEvent(new Event(this.paused?'pause':'play'));this.dispatchEvent(new Event('timeupdate'));
  }
  async play(){
    const version=++this.generation;
    if(!this.usesBuffer){if(this.mediaGain)this.fadeMedia(1);if(this.context?.state==='suspended')await this.context.resume();if(version!==this.generation)return;const pending=this.media.play();this.dispatchEvent(new Event('play'));try{await pending;}catch(error){if(version===this.generation)throw error;}return;}
    if(this.running)return;
    await this.context.resume();if(version!==this.generation)return;if(!this.range&&this.position>=this.duration)this.position=0;
    this.running=true;this.restart();this.dispatchEvent(new Event('play'));
  }
  pause(){++this.generation;if(!this.usesBuffer){this.media.pause();this.dispatchEvent(new Event('pause'));return;}if(!this.running)return;this.position=this.currentTime;this.running=false;this.stopSource();this.dispatchEvent(new Event('pause'));}
  applyPendingLoop(lookahead=0){
    const pending=this.pendingLoop;
    if(!pending)return;
    const clock=this.context.currentTime;
    if(this.running&&clock+lookahead<pending.when)return;
    const time=this.currentTime;
    this.pendingLoop=null;
    this.range=pending.range;this.loopBuffer=pending.buffer;
    this.position=this.running
      ? wrapLoop(this.range.start+Math.max(0,clock-pending.when)*this.rate,this.range)
      : time>=this.range.start&&time<this.range.end?time:this.range.start;
    if(this.running)this.restart(Math.max(clock,pending.when));
    this.dispatchEvent(new Event('timeupdate'));
  }
  pulse(now){this.applyPendingLoop(.024);if(this.usesBuffer&&now-this.lastPulse>80){this.lastPulse=now;this.dispatchEvent(new Event('timeupdate'));}}
  dispose(){this.disposed=true;this.endScrub();this.pause();this.stopSource();this.media.removeAttribute('src');this.media.load();this.mediaSource?.disconnect();this.mediaGain?.disconnect();if(this.previewPitchParams&&this.pitchNode)this.pitchNode.onaudioprocess=null;if(!this.usesSignalsmith){this.pitchNode?.disconnect();this.pitchNode?.port?.close();}this.experimentalPitch?.dispose();this.channel?.dispose();this.gain?.disconnect();}
}
