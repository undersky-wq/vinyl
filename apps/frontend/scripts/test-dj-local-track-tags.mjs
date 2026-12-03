import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readLocalTrackTags} from '../public/dj/local-track-tags.mjs';

const syncSize=size=>Buffer.from([size>>>21&127,size>>>14&127,size>>>7&127,size&127]);
function frame(id,payload,flags=0){
  return Buffer.concat([Buffer.from(id),syncSize(payload.length),Buffer.from([0,flags]),payload]);
}
function v4(...frames){
  const body=Buffer.concat(frames);
  return new Blob([Buffer.from([73,68,51,4,0,0]),syncSize(body.length),body]);
}

test('reads v2.4 UTF-8 frames with syncsafe sizes and ignores linked artwork',async()=>{
  const title='Пластинка '.repeat(12).trim();
  const file=v4(
    frame('TIT2',Buffer.concat([Buffer.from([3]),Buffer.from(title)])),
    frame('TPE1',Buffer.from('\x03DJ One')),
    frame('APIC',Buffer.from('\0-->\0\x03\0https://example.test/cover.jpg')),
  );
  assert.deepEqual(await readLocalTrackTags(file),{title,artist:'DJ One'});
});

test('fills a missing field from ID3v1 without replacing a newer title',async()=>{
  const tail=Buffer.alloc(128);
  tail.write('TAGOld title');
  tail.write('Old artist',33);
  const file=new Blob([v4(frame('TIT2',Buffer.from('\x03New title'))),tail]);
  assert.deepEqual(await readLocalTrackTags(file),{title:'New title',artist:'Old artist'});
});

test('truncated and untagged files retain their import fallback',async()=>{
  const truncated=new Blob([Buffer.from([73,68,51,4,0,0]),syncSize(200),Buffer.from('TIT2'),syncSize(190),Buffer.from([0,0,3])]);
  assert.deepEqual(await readLocalTrackTags(truncated),{});
  assert.deepEqual(await readLocalTrackTags(new Blob([Buffer.from([255,251,144])])),{});
});
