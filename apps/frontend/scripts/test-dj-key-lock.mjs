import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {runInNewContext} from 'node:vm';

const sampleRate=44100,blockSize=128,total=blockSize*1024;
const tau=2*Math.PI;
let Processor;
runInNewContext(readFileSync(new URL('../public/dj/key-lock-processor.mjs',import.meta.url),'utf8'),{
  sampleRate,AudioWorkletProcessor:class {},registerProcessor(_name,implementation){Processor=implementation;},
});

function render(rate,enabled){
  const processor=new Processor();
  const before=new Float32Array(total),after=new Float32Array(total);
  const attacks=[];
  for(let frame=0;frame<total;frame++){
    const trackTime=frame/sampleRate*rate;
    let signal=.032*Math.sin(tau*440*trackTime);
    if(trackTime>=.27){
      const beat=(trackTime-.27)/.5,t=(beat-Math.floor(beat))*.5;
      if(frame===0||Math.floor((trackTime-rate/sampleRate-.27)/.5)<Math.floor(beat))attacks.push(frame+processor.latency);
      signal+=.68*Math.sin(tau*(52*t+1.2*(1-Math.exp(-t/.011))))*Math.min(t/.0008,1)*Math.exp(-t/.025);
      signal+=.32*Math.sin(tau*2300*t)*Math.exp(-t/.0012);
    }
    before[frame]=signal;
  }
  const params={rate:[rate],enabled:[Number(enabled)]};
  for(let i=0;i<total;i+=blockSize){
    const input=before.subarray(i,i+blockSize),output=after.subarray(i,i+blockSize);
    processor.process([[input,input]],[[output,new Float32Array(blockSize)]],params);
  }
  return {after,attacks};
}

function power(data,begin,count,hz){
  let re=0,im=0;
  for(let i=0;i<count;i++){
    const phase=tau*hz*i/sampleRate,value=data[begin+i]*(.5-.5*Math.cos(tau*i/count));
    re+=value*Math.cos(phase);im+=value*Math.sin(phase);
  }
  return re*re+im*im;
}

for(const rate of [.92,1.08]){
  test(`Key Lock keeps one kick attack and still shifts sustained notes at ${rate}x`,()=>{
    const dry=render(rate,false),locked=render(rate,true);
    const errors=reference=>dry.attacks.map(frame=>{
      let peak=0;
      for(let i=frame-Math.round(.012*sampleRate);i<frame+Math.round(.064*sampleRate);i++)
        peak=Math.max(peak,Math.abs(reference.after[i]-dry.after[i]));
      return peak;
    });
    assert.ok(Math.max(...errors(locked))<.03,`attack must match single dry hit: ${errors(locked)}`);
    const begin=dry.attacks[0]+Math.round(.15*sampleRate),count=Math.round(.2*sampleRate);
    const corrected=Math.max(...[436,438,440,442,444].map(hz=>power(locked.after,begin,count,hz)));
    assert.ok(corrected>10*power(locked.after,begin,count,440*rate),'sustained tone must still be corrected');
  });
}
