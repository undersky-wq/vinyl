export function beatAt(time,bpm,offset=0){return Math.floor((time-offset)/(60/bpm)+1e-7);}
export function snapBeat(time,bpm,offset=0){return Math.max(0,offset+Math.round((time-offset)/(60/bpm))*60/bpm);}
export function makeLoop(time,bpm,offset,beats,duration){
  if(!(bpm>0)||!(duration>0)||!(beats>0))return null;
  const period=60/bpm,length=period*beats;
  let index=Math.max(Math.ceil(-offset/period),beatAt(time,bpm,offset)),start=offset+index*period;
  if(start<0)start=offset+(index+1)*period;
  if(start+length>duration){index=Math.floor((duration-length-offset)/period);start=offset+index*period;}
  if(start<0||start+length>duration+1e-6)return null;
  return {start,end:start+length,beats};
}
export function resizeLoop(loop,bpm,beats,duration,position=loop.start){
  const length=60/bpm*beats;
  const start=beats<loop.beats
    ? loop.start+Math.floor(Math.max(0,Math.min(position,loop.end-1e-7)-loop.start)/length)*length
    : loop.start;
  const end=start+length;
  if(!(bpm>0&&beats>0&&end<=duration+1e-6))return null;
  return {start,end:Math.min(end,duration),beats};
}
export function wrapLoop(time,loop){return loop.start+((time-loop.start)%(loop.end-loop.start)+(loop.end-loop.start))%(loop.end-loop.start);}
