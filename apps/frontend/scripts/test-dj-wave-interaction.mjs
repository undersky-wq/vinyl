import assert from 'node:assert/strict';
import {test} from 'node:test';
import {MAX_SCRUB_RATE,WAVE_THROW_MS,WaveHold,waveThrowAt} from '../public/dj/wave-interaction.mjs';

function grab(){
  const hold=new WaveHold();
  hold.begin({pointerId:1,x:250,time:8,view:{start:4,span:8},width:500,left:0,playing:true,now:0});
  return hold;
}

test('a fast waveform throw follows the last direction with bounded speed',()=>{
  const hold=grab();
  assert.equal(hold.move(1,185,20),9.04);
  assert.equal(hold.finish(1,185,23).velocity,MAX_SCRUB_RATE);
  const reverse=grab();
  reverse.move(1,185,20);
  reverse.move(1,220,36);
  assert.ok(reverse.finish(1,220,40).velocity<0);
});

test('letting the waveform settle before release does not throw it',()=>{
  const hold=grab();
  hold.move(1,185,20);
  hold.move(1,185,114);
  assert.equal(hold.finish(1,185,115).velocity,0);
  const tap=grab().finish(1,252,45);
  assert.equal(tap.click,true);
  assert.equal(tap.velocity,0);
});

test('a throw decays toward playback speed or a stop',()=>{
  assert.ok(waveThrowAt(30,-7,1).distance<0);
  assert.ok(waveThrowAt(250,-7,1).velocity>.7);
  const slow=waveThrowAt(WAVE_THROW_MS,7,0);
  assert.ok(slow.done&&slow.distance>0&&slow.velocity<.2);
  assert.deepEqual(waveThrowAt(WAVE_THROW_MS+100,7,0),slow);
});
