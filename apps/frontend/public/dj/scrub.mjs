export class ScrubReader {
  constructor(buffer,outputRate,position){
    this.channels=Array.from({length:Math.min(2,buffer.numberOfChannels)},(_,ch)=>buffer.getChannelData(ch));
    this.length=buffer.length;
    this.sampleScale=buffer.sampleRate/outputRate;
    this.outputRate=outputRate;
    this.position=this.target=position*buffer.sampleRate;
    this.speed=0;
    this.limit=1;
    this.gain=0;
    this.filtered=[0,0];
    this.speedStep=1-Math.exp(-1/(outputRate*.004));
    this.gainStep=1-Math.exp(-1/(outputRate*.003));
  }

  move(position,speed){
    const sampleRate=this.outputRate*this.sampleScale;
    this.target=Math.max(0,Math.min(this.length-1,position*sampleRate));
    this.limit=Math.max(.5,Math.abs(speed));
  }

  render(output){
    const driftGain=1/(this.outputRate*.014*this.sampleScale);
    for(let i=0;i<output[0].length;i++){
      const desired=Math.max(-this.limit,Math.min(this.limit,(this.target-this.position)*driftGain));
      this.speed+=(desired-this.speed)*this.speedStep;
      this.position=Math.max(0,Math.min(this.length-1,this.position+this.speed*this.sampleScale));
      const index=Math.floor(this.position),fraction=this.position-index,next=Math.min(index+1,this.length-1);
      this.gain+=(Math.min(.85,Math.abs(this.speed)*4)-this.gain)*this.gainStep;
      const lowPass=Math.min(1,1.8/Math.max(1,Math.abs(this.speed)));
      for(let ch=0;ch<output.length;ch++){
        const samples=this.channels[ch]??this.channels[0];
        const sample=samples[index]+(samples[next]-samples[index])*fraction;
        this.filtered[ch]+=(sample-this.filtered[ch])*lowPass;
        output[ch][i]=this.filtered[ch]*this.gain;
      }
    }
  }
}

export function createScrubVoice(context,buffer,position,destination){
  if(typeof context.createScriptProcessor!=='function')return null;
  const reader=new ScrubReader(buffer,context.sampleRate,position);
  const node=context.createScriptProcessor(512,0,2);
  const output=[null,null];
  node.onaudioprocess=({outputBuffer})=>{
    for(let ch=0;ch<output.length;ch++)output[ch]=outputBuffer.getChannelData(ch);
    reader.render(output);
  };
  node.connect(destination);
  return {
    move:(time,speed)=>reader.move(time,speed),
    disconnect(){node.onaudioprocess=null;node.disconnect();},
  };
}
