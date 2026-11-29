class KeyLockProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      {name:'rate',defaultValue:1,minValue:.5,maxValue:2,automationRate:'k-rate'},
      {name:'enabled',defaultValue:0,minValue:0,maxValue:1,automationRate:'k-rate'},
    ];
  }

  constructor() {
    super();
    this.latency=Math.round(sampleRate*.032);
    this.maxDrift=Math.round(sampleRate*.013);
    this.search=Math.round(sampleRate*.010);
    this.fadeFrames=Math.round(sampleRate*.003);
    this.matchFrames=Math.round(sampleRate*.005);
    this.size=2**Math.ceil(Math.log2(this.latency+this.maxDrift+this.fadeFrames+4));
    this.mask=this.size-1;
    this.history=[new Float32Array(this.size),new Float32Array(this.size)];
    this.write=0;
    this.delay=this.latency;
    this.nextDelay=this.latency;
    this.fade=0;
    this.hold=0;
    this.refractory=0;
    this.level=0;
    this.edge=0;
    this.previous=[0,0];
    this.levelDecay=Math.exp(-1/(sampleRate*.045));
    this.edgeDecay=Math.exp(-1/(sampleRate*.025));
    this.protectFrames=Math.round(sampleRate*.105);
    this.retriggerFrames=Math.round(sampleRate*.12);
  }

  read(channel,delay) {
    const index=this.write-delay,whole=Math.floor(index),fraction=index-whole;
    const left=channel[whole&this.mask];
    return left+(channel[(whole+1)&this.mask]-left)*fraction;
  }

  match(offset) {
    const centre=Math.round(this.delay),anchor=this.write-centre;
    const stride=Math.max(2,Math.round(sampleRate/11025));
    let dot=0,a2=0,b2=0;
    for(let i=0;i<this.matchFrames;i+=stride){
      const a=(anchor+i)&this.mask,b=(anchor+i-offset)&this.mask;
      for(const channel of this.history){
        const x=channel[a],y=channel[b];
        dot+=x*y;a2+=x*x;b2+=y*y;
      }
    }
    return a2<1e-9&&b2<1e-9?1:2*dot/Math.max(1e-9,a2+b2);
  }

  align() {
    const centre=Math.round(this.delay),target=this.latency-centre;
    const step=Math.max(2,Math.round(sampleRate/7350));
    let best=target,score=this.match(best);
    const ranked=offset=>this.match(offset)-.08*Math.abs(offset-target)/this.search;
    for(let offset=target-this.search;offset<=target+this.search;offset+=step){
      const value=ranked(offset);
      if(value>score){best=offset;score=value;}
    }
    const coarse=best;
    for(let offset=Math.max(target-this.search,coarse-step);offset<=Math.min(target+this.search,coarse+step);offset++){
      const value=ranked(offset);
      if(value>score){best=offset;score=value;}
    }
    return this.delay+best;
  }

  process([input],[output],{rate,enabled}) {
    if(!output.length)return true;
    const correction=1-1/rate[0];
    const active=enabled[0]&&Math.abs(correction)>.0002;
    for(let i=0;i<output[0].length;i++){
      let level=0,edge=0;
      for(let ch=0;ch<output.length;ch++){
        const sample=input[ch]?.[i]??input[0]?.[i]??0;
        this.history[ch][this.write]=sample;
        level=Math.max(level,Math.abs(sample));
        edge=Math.max(edge,Math.abs(sample-this.previous[ch]));
        this.previous[ch]=sample;
      }
      // Look ahead and pass the attack and early decay on a single read head.
      if(this.refractory>0)this.refractory--;
      if(!this.refractory&&(level>Math.max(.014,this.level*2.6)||edge>Math.max(.007,this.edge*3.5))){
        this.hold=this.protectFrames;
        this.refractory=this.retriggerFrames;
      }
      this.level=Math.max(level,this.level*this.levelDecay);
      this.edge=Math.max(edge,this.edge*this.edgeDecay);
      const stretch=active&&this.hold===0;
      if(this.hold>0)this.hold--;
      if(!this.fade){
        if(!stretch&&this.delay!==this.latency){
          this.nextDelay=this.latency;this.fade=1;
        }else if(stretch&&Math.abs(this.delay-this.latency)>=this.maxDrift){
          this.nextDelay=this.align();this.fade=1;
        }
      }
      // Only overlap during a phase-matched splice, not throughout playback.
      const blend=this.fade?.5-.5*Math.cos(Math.PI*this.fade/this.fadeFrames):0;
      for(let ch=0;ch<output.length;ch++){
        const history=this.history[ch];
        const head=this.read(history,this.delay);
        output[ch][i]=blend?head+(this.read(history,this.nextDelay)-head)*blend:head;
      }
      const drift=stretch?correction:0;
      this.delay+=drift;
      if(this.fade){
        this.nextDelay+=drift;
        if(this.fade++===this.fadeFrames){this.delay=this.nextDelay;this.fade=0;}
      }
      this.write=(this.write+1)&this.mask;
    }
    return true;
  }
}

registerProcessor('vinyl-key-lock',KeyLockProcessor);
