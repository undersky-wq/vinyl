export function quantizePosition(time,bpm,offset,duration,beats=1){
  if(!(bpm>0)||!(duration>0))return null;
  const step=60/bpm*beats,min=Math.ceil(-offset/step),max=Math.floor((duration-.00001-offset)/step);
  if(max<min)return null;
  const index=Math.max(min,Math.min(max,Math.round((time-offset)/step)));
  return Math.max(0,offset+index*step);
}
export function syncPosition(time,bpm,offset,reference,beats=4,duration=Infinity,start=0){
  if(!(bpm>0)||!(reference.originalBpm>0))return null;
  const position=(reference.time-reference.offset)/(60/reference.originalBpm),phase=((position%beats)+beats)%beats;
  const current=(time-offset)/(60/bpm),minimum=Math.ceil(((start-offset)/(60/bpm)-phase)/beats-1e-9),maximum=Math.floor(((duration-.00001-offset)/(60/bpm)-phase)/beats);
  if(maximum<minimum)return null;
  const bar=Math.max(minimum,Math.min(maximum,Math.round((current-phase)/beats)));
  return offset+(bar*beats+phase)*60/bpm;
}
export class WaveHold{
  begin({pointerId,x,time,view,width,left,playing,now}){this.active={pointerId,x,time,view:{...view},width,left,playing,now,moved:false,target:time};return this.active;}
  move(pointerId,x){const a=this.active;if(!a||pointerId!==a.pointerId)return null;if(Math.abs(x-a.x)>6)a.moved=true;if(a.moved)a.target=a.time-(x-a.x)/a.width*a.view.span;return a.target;}
  finish(pointerId,x,now,cancelled=false){const a=this.active;if(!a||pointerId!==a.pointerId)return null;this.active=null;
    const click=!cancelled&&!a.moved&&now-a.now<220;
    return {target:click?a.view.start+(x-a.left)/a.width*a.view.span:a.target,resume:a.playing&&!cancelled,click,moved:a.moved};
  }
}
