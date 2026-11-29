let shared;
const outputs = new WeakMap();

export function mixOutput(context) {
  if (!outputs.has(context)) {
    const output = context.createGain();
    output.connect(context.destination);
    outputs.set(context, output);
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
