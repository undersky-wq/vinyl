import {estimateBpm} from './bpm.mjs';
import {estimateKey} from './key.mjs';
self.onmessage=({data})=>{
  try{
    const grid=estimateBpm(data.samples,data.sampleRate,data.hint);
    self.postMessage({result:{bpm:null,...grid,musicalKey:estimateKey(data.samples,data.sampleRate),keyAnalyzed:true}});
  }catch{self.postMessage({result:null});}
};
