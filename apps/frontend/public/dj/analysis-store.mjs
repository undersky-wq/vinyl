export async function trackFingerprint(bytes){
  const digest=await crypto.subtle.digest('SHA-256',bytes);
  return [...new Uint8Array(digest)].map(x=>x.toString(16).padStart(2,'0')).join('');
}
export class AnalysisStore{
  constructor(storage){this.storage=storage;this.values=new Map();this.pending=new Map();this.listeners=new Set();}
  get(key){
    if(this.values.has(key))return this.values.get(key);
    try{
      const saved=JSON.parse(this.storage?.getItem('airdeck-grid-v1:'+key)??'null');
      if(saved&&Number.isFinite(saved.bpm)&&saved.bpm>0&&Number.isFinite(saved.offset)){
        this.values.set(key,saved);
        return saved;
      }
    }catch{}
  }
  set(key,value){this.values.set(key,value);for(const listener of this.listeners)listener(key,value);return value;}
  saveGrid(key,value){
    this.set(key,value);
    const {bpm,source,offset,gridManual,musicalKey,keyAnalyzed}=value;
    try{
      if(!this.storage)return false;
      this.storage.setItem('airdeck-grid-v1:'+key,JSON.stringify({bpm,source,offset,gridManual,musicalKey,keyAnalyzed}));
      return true;
    }catch{return false;}
  }
  subscribe(listener){this.listeners.add(listener);return ()=>this.listeners.delete(listener);}
  async run(key,compute,complete=()=>true){
    const cached=this.get(key);
    if(cached&&complete(cached))return cached;
    if(!this.pending.has(key)){
      const job=Promise.resolve().then(compute).then(value=>{
        const current=this.get(key);
        if(!current)return value?this.set(key,value):null;
        if(value?.keyAnalyzed && !current.keyAnalyzed)return this.set(key,{...value,...current,musicalKey:value.musicalKey,keyAnalyzed:true});
        return current;
      }).finally(()=>this.pending.delete(key));
      this.pending.set(key,job);
    }
    return this.pending.get(key);
  }
}
let browserStorage;
try{browserStorage=globalThis.localStorage;}catch{}
export const analyses=new AnalysisStore(browserStorage);
export const automaticAnalyses=new AnalysisStore();

export function withGridCorrection(analysis,correction){
  if(!correction||(correction.source!=='manual'&&!correction.gridManual))return analysis;
  return {
    ...(analysis??correction),
    bpm:correction.source==='manual'?correction.bpm:analysis?.bpm??correction.bpm,
    source:correction.source==='manual'?'manual':analysis?.source??correction.source,
    offset:correction.gridManual?correction.offset:analysis?.offset??correction.offset,
    gridManual:!!correction.gridManual,
  };
}

function catalogStorageKey({audioFileId,audioRevision}){
  return audioFileId&&audioRevision?'vinyl-dj-analysis-v1:'+audioFileId+':'+audioRevision:null;
}

export function readCatalogAnalysis(item){
  const key=catalogStorageKey(item);
  if(!key)return null;
  try{
    const saved=JSON.parse(browserStorage?.getItem(key)??'null');
    return saved&&Number.isFinite(saved.offset)?saved:null;
  }catch{return null;}
}

export function saveCatalogAnalysis(item,result){
  const key=catalogStorageKey(item);
  if(!key)return;
  try{browserStorage?.setItem(key,JSON.stringify(result));}catch{}
}

export const MAX_ANALYSIS_BYTES=100*1024*1024;

export async function analyzeDecoded(decoded,hint=null,signal){
  signal?.throwIfAborted();
  const targetRate=11025;
  // Downmix and resample off the UI thread, using the audio renderer's
  // anti-aliasing filter before estimating the beat grid and musical key.
  const offline=new OfflineAudioContext(1,Math.max(1,Math.ceil(decoded.duration*targetRate)),targetRate);
  const source=offline.createBufferSource();source.buffer=decoded;source.connect(offline.destination);source.start();
  const mono=await offline.startRendering();
  signal?.throwIfAborted();
  const samples=mono.getChannelData(0).slice();
  return new Promise((resolve,reject)=>{
    const worker=new Worker(new URL('./bpm-worker.mjs',import.meta.url),{type:'module'});
    const stop=()=>{clearTimeout(timer);worker.terminate();signal?.removeEventListener('abort',abort);};
    const abort=()=>{stop();reject(signal.reason);};
    const timer=setTimeout(()=>{stop();reject(Error('Время анализа истекло'));},Math.max(30000,decoded.duration*150));
    signal?.addEventListener('abort',abort,{once:true});
    worker.onmessage=({data})=>{stop();resolve(data.result?{...data.result,source:hint?'known':data.result.bpm?'auto':'',gridManual:false}:null);};
    worker.onerror=()=>{stop();reject(Error('Не удалось выполнить анализ'));};
    worker.postMessage({samples,sampleRate:targetRate,hint},[samples.buffer]);
  });
}
