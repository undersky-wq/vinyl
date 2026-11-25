const major = [6.35,2.23,3.48,2.33,4.38,4.09,2.52,5.19,2.39,3.66,2.29,2.88];
const minor = [6.33,2.68,3.52,5.38,2.60,3.53,2.54,4.75,3.98,2.69,3.34,3.17];
const notes = ['C','C♯','D','E♭','E','F','F♯','G','A♭','A','B♭','B'];

// Sample tapered windows from start to finish. Goertzel measures the energy
// at the equal-tempered note frequencies without an external model.
export function estimateKey(samples, sampleRate) {
  const size = 4096, chroma = new Float64Array(12);
  const window = Float64Array.from({length:size}, (_,i) => .5-.5*Math.cos(2*Math.PI*i/(size-1)));
  const frame = new Float64Array(size);
  const first = 36, coefficients = Float64Array.from({length:60}, (_,i) =>
    2 * Math.cos(2*Math.PI*440*2**((first+i-69)/12)/sampleRate));
  const energy = new Float64Array(coefficients.length);
  const hop = Math.max(size, Math.round(samples.length/480), Math.round(sampleRate*.5));
  for (let start = 0; start + size <= samples.length; start += hop) {
    for (let i=0;i<size;i++) frame[i]=samples[start+i]*window[i];
    for (let k=0;k<coefficients.length;k++) {
      let a=0,b=0; const coeff=coefficients[k];
      for(let i=0;i<size;i++){const value=frame[i]+coeff*a-b;b=a;a=value;}
      energy[k]=Math.sqrt(Math.max(0,a*a+b*b-coeff*a*b));
    }
    const local=new Float64Array(12);
    for(let k=1;k<energy.length-1;k++) {
      if(energy[k]>energy[k-1] && energy[k]>=energy[k+1])
        local[(first+k)%12]+=energy[k];
    }
    const total=local.reduce((a,b)=>a+b,0);
    if(total>1) for(let i=0;i<12;i++) chroma[i]+=local[i]/total;
  }
  const mean=chroma.reduce((a,b)=>a+b,0)/12;
  const norm=Math.sqrt(chroma.reduce((s,x)=>s+(x-mean)**2,0));
  if(!norm)return null;
  let best=0, key=null;
  for(const profile of [major,minor]){
    const avg=profile.reduce((a,b)=>a+b,0)/12;
    const den=norm*Math.sqrt(profile.reduce((s,x)=>s+(x-avg)**2,0));
    for(let root=0;root<12;root++){
      let score=0;
      for(let i=0;i<12;i++)score+=(chroma[(i+root)%12]-mean)*(profile[i]-avg)/den;
      if(score>best){best=score;key=notes[root]+(profile===minor?'m':'');}
    }
  }
  return best>=.45?key:null;
}
