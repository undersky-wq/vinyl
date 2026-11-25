// Estimate a fixed tempo from rhythmic onsets. Half/double-time ambiguity remains
// possible, so the UI marks estimates and always permits a manual correction.
export function estimateBpm(samples,sampleRate,hint=null){
  if(!samples?.length||samples.length/sampleRate<6)return null;
  const hop=Math.max(1,Math.round(sampleRate/200)),fps=sampleRate/hop;
  const frames=Math.floor(samples.length/hop),onsets=new Float32Array(frames);
  const bassEnvelope=new Float32Array(frames),wideEnvelope=new Float32Array(frames);
  let low=0,sub=0,previous=0,total=0;
  const alpha=1-Math.exp(-2*Math.PI*160/sampleRate), subAlpha=1-Math.exp(-2*Math.PI*85/sampleRate);
  for(let f=0;f<frames;f++){
    let sum=0,full=0,bottom=0;
    for(let j=f*hop;j<(f+1)*hop;j++){const s=samples[j];low+=alpha*(s-low);sub+=subAlpha*(low-sub);sum+=low*low;bottom+=sub*sub;full+=s*s;}
    const energy=Math.sqrt(bottom/hop)+.45*Math.sqrt(sum/hop)+.07*Math.sqrt(full/hop);
    bassEnvelope[f]=Math.sqrt(bottom/hop);wideEnvelope[f]=Math.sqrt(full/hop);
    onsets[f]=Math.max(0,energy-previous);previous=energy;total+=onsets[f]*onsets[f];
  }
  if(total<1e-7)return null;
  const attacks = beatAttacks(onsets, fps);
  function grid(seed,refine){
    const result=fitBeatGrid(attacks,fps,frames,seed,refine);
    result.offset=attackPhase(bassEnvelope,wideEnvelope,fps,result.bpm,result.offset);
    return result;
  }
  if(hint>0)return {...grid(hint,false),confidence:1};
  // Correlate onset envelopes, then score periodic alignment at several beats.
  const corr=new Float64Array(Math.ceil(fps*3.1)+2);
  for(let lag=1;lag<corr.length;lag++){let sum=0;for(let i=lag;i<frames;i++)sum+=onsets[i]*onsets[i-lag];corr[lag]=sum/total*frames/(frames-lag);}
  const at=lag=>{const i=Math.floor(lag),t=lag-i;return i+1<corr.length?corr[i]*(1-t)+corr[i+1]*t:0;};
  const candidates=[];
  for(let bpm=60;bpm<=200;bpm+=.1){const lag=60*fps/bpm;const score=at(lag)+.5*at(2*lag)+.25*at(3*lag);candidates.push({bpm,score});}
  candidates.sort((a,b)=>b.score-a.score);const best=candidates[0];
  if(best.score<.12)return null;
  // Prefer the fundamental over an equally strong double-period peak.
  const doubled=candidates.find(x=>Math.abs(x.bpm-best.bpm*2)<.6&&x.score>best.score*.94);
  const selected={...(doubled||best)};
  // DJ default: prefer 120 over the common half-time reading of 60.
  // Explicit manual/known hints above are never folded.
  if(selected.bpm<80)selected.bpm*=2;
  return {...grid(selected.bpm,true),confidence:Math.min(1,selected.score/1.2)};
}
// Keep locally prominent attacks. Normalize each block so the loudest section
// cannot set the phase for the entire recording.
function attackPhase(low,wide,fps,bpm,fallback){
  const period=60/bpm, bins=Math.max(24,Math.round(period*fps));
  const bass=new Float64Array(bins), treble=new Float64Array(bins);
  for(let i=2;i<low.length-6;i++){
    const slot=Math.round(i/fps/period*bins)%bins;
    // The rise into a kick starts before its low-frequency energy reaches a peak.
    bass[slot]+=Math.max(0,Math.min(low[i+2],low[i+4])-Math.max(low[i-1],low[i-2]));
    treble[slot]+=Math.max(0,wide[i]-wide[i-2]);
  }
  const bmax=Math.max(...bass),tmax=Math.max(...treble);
  if(!bmax||!tmax)return fallback;
  let best=-1,at=0;
  for(let i=0;i<bins;i++){
    let score=0;
    for(let j=-1;j<=1;j++){
      const k=(i+j+bins)%bins;
      score+=(j===0?1:.5)*(bass[k]/bmax+.9*treble[k]/tmax);
    }
    if(score>best){best=score;at=i;}
  }
  return at*period/bins;
}

function beatAttacks(onsets, fps) {
  const attacks = [], block = Math.round(4 * fps);
  for (let start = 0; start < onsets.length; start += block) {
    const peaks = [];
    for (let i = Math.max(1, start); i < Math.min(start + block, onsets.length - 1); i++) {
      if (onsets[i] > onsets[i - 1] && onsets[i] >= onsets[i + 1]) peaks.push(i);
    }
    peaks.sort((a, b) => onsets[b] - onsets[a]);
    const max = onsets[peaks[0]];
    for (const i of peaks.slice(0, 20)) {
      if (onsets[i] > Math.max(.0001, max * .09)) attacks.push([i / fps, onsets[i] / max]);
    }
  }
  return attacks;
}

function fitBeatGrid(attacks, fps, frames, seed, refine) {
  const bins = 64, histogram = new Float64Array(bins);
  let best = {score: -1, bpm: seed, phase: 0};
  function score(bpm) {
    histogram.fill(0);
    for (const [t, weight] of attacks) {
      const position = t * bpm / 60 * bins;
      const slot = Math.floor(position), fraction = position - slot;
      histogram[slot % bins] += weight * (1 - fraction);
      histogram[(slot + 1) % bins] += weight * fraction;
    }
    for (let i = 0; i < bins; i++) {
      const left = histogram[(i + bins - 1) % bins], center = histogram[i], right = histogram[(i + 1) % bins];
      const strength = center + .7 * (left + right) + .25 * (histogram[(i + bins - 2) % bins] + histogram[(i + 2) % bins]);
      if (strength > best.score) best = {bpm, phase: (i + (right-left)/(left+center+right || 1)) / bins, score: strength};
    }
  }
  if (refine) {
    // A tempo candidate must retain its phase across the recording. Limit the
    // time used in the coarse pass to keep the frequency search affordable.
    const all = attacks;
    // A short intro can be silent or rhythmically unrelated. Use the strongest
    // continuous minute; test a wider neighbourhood than a single lag bin.
    const windows = new Map();
    for (const [time, weight] of all) {
      const block=Math.floor(time/30);
      windows.set(block,(windows.get(block)||0)+weight);
    }
    let start=0, maximum=0;
    for(const [block,weight] of windows){
      const strength=weight+(windows.get(block+1)||0);
      if(strength>maximum){maximum=strength;start=block*30;}
    }
    attacks=all.filter(([time])=>time>=start&&time<start+60).map(([time,weight])=>[time-start,weight]);
    for (let bpm = Math.max(60,seed - 9); bpm <= Math.min(210,seed + 9); bpm += .04) score(bpm);
    const coarse = best.bpm;
    attacks = all;
    best.score = -1;
    const step = Math.max(.001, Math.min(.015, 60 / (frames / fps * bins)));
    for (let bpm = coarse - .6; bpm <= coarse + .6; bpm += step) score(bpm);
    if (step > .001) {
      const center = best.bpm;
      for (let bpm = center - step; bpm <= center + step; bpm += .001) score(bpm);
    }
  } else score(seed);
  const period = 60 / best.bpm;
  let offset = ((best.phase + 1) % 1) * period;
  if (period - offset < 1 / fps) offset = 0;
  return {bpm: Math.round(best.bpm * 10000) / 10000, offset};
}
export {effectiveBpm} from './tempo.mjs';
