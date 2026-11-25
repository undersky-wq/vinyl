// Short, tapered grains follow pointer speed and direction. Build only the
// samples needed for the next grain, including when reading backwards.
export function scrubGrain(context, buffer, position, velocity, destination) {
  const rate=buffer.sampleRate, length=Math.round(rate*.055);
  const grain=context.createBuffer(buffer.numberOfChannels,length,rate);
  for(let ch=0;ch<buffer.numberOfChannels;ch++){
    const input=buffer.getChannelData(ch),out=grain.getChannelData(ch);
    for(let i=0;i<length;i++){
      const cursor=position*rate+i*velocity, j=Math.floor(cursor), mix=cursor-j;
      if(j<0||j+1>=input.length)continue;
      const envelope=Math.min(1,i/(rate*.006),(length-1-i)/(rate*.022));
      out[i]=(input[j]+mix*(input[j+1]-input[j]))*envelope*.75;
    }
  }
  const source=context.createBufferSource();source.buffer=grain;source.connect(destination);
  source.onended=()=>source.disconnect();source.start();return source;
}
