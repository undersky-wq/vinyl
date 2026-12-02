import assert from 'node:assert/strict';
import {test} from 'node:test';
import {ScrubReader} from '../public/dj/scrub.mjs';

const sampleRate=44100;
const samples=Float32Array.from({length:sampleRate},(_,i)=>Math.sin(2*Math.PI*440*i/sampleRate));
const buffer={numberOfChannels:1,length:samples.length,sampleRate,getChannelData:()=>samples};

test('one continuous stereo read head follows the drag and reverses without a position jump',()=>{
  const reader=new ScrubReader(buffer,sampleRate,.25);
  const output=[new Float32Array(512),new Float32Array(512)];
  reader.move(.8,2);
  for(let i=0;i<4;i++)reader.render(output);
  assert.ok(reader.speed>1.9);
  assert.deepEqual(output[0],output[1]);
  const before=reader.position,last=output[0].at(-1);
  reader.move(.1,-2);
  reader.render(output);
  assert.ok(Math.abs(last-output[0][0])<.15);
  for(let i=0;i<4;i++)reader.render(output);
  assert.ok(reader.speed< -1.9&&reader.position<before);
});

test('the scrub audio goes silent when the gesture stops moving',()=>{
  const reader=new ScrubReader(buffer,sampleRate,.25);
  const output=[new Float32Array(512)];
  reader.move(.3,2);
  for(let i=0;i<30;i++)reader.render(output);
  assert.ok(Math.abs(reader.position-.3*sampleRate)<.1);
  assert.ok(output[0].every(sample=>Math.abs(sample)<.001));
});
