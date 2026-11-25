let shared;
const outputs = new WeakMap();
export function mixOutput(context) {
  if (!outputs.has(context)) {
    const limiter=context.createDynamicsCompressor();
    limiter.threshold.value=-2; limiter.knee.value=2; limiter.ratio.value=18;
    limiter.attack.value=.002; limiter.release.value=.08;
    limiter.connect(context.destination);outputs.set(context,limiter);
  }
  return outputs.get(context);
}
export function deckAudioContext(){
  if(!shared||shared.state==='closed'){
    shared=new AudioContext({sampleRate:44100,latencyHint:'interactive'});
    window.addEventListener('pagehide',()=>shared?.close(),{once:true});
  }
  return shared;
}
