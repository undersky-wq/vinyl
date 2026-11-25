import {syncPosition} from './wave-interaction.mjs';
import {wrapLoop} from './beatgrid.mjs';
function future(snapshot,seconds){let time=snapshot.time+(snapshot.paused?0:seconds*snapshot.rate);if(snapshot.loop)time=wrapLoop(time,snapshot.loop);return {...snapshot,time};}
function shifted(reference, beats) {
  return beats ? {...reference,time:reference.time+beats*60/reference.originalBpm} : reference;
}
function nearestBeat(deck,reference){
  return syncPosition(deck.time,deck.originalBpm,deck.offset,reference,1,deck.loop?.end??deck.duration,deck.loop?.start??0);
}
export class PhaseSync{
  constructor(decks,notice,changed=()=>{}){this.decks=decks;this.notice=notice;this.changed=changed;this.pair=null;this.version=0;this.lastUpdate=0;this.guardUntil=0;}
  async toggle(id,master){if(this.pair?.follower===id&&this.pair.master===master){await this.disable();return true;}return this.enable(id,master);}
  async disable(){
    ++this.version;this.pair=null;this.changed(null);
    await Promise.all(Object.values(this.decks).map(async deck=>{
      deck.audio.syncLocked=false;
      try{await deck.audio.releaseBufferMode();}finally{deck.syncAudioUI();}
    }));
  }
  async enable(id,master){
    const follower=this.decks[id],leader=this.decks[master],a=leader.getVisualState(),b=follower.getVisualState(),context=leader.audio.context;
    if(a.loading||b.loading||!a.originalBpm||!b.originalBpm||!a.trackKey||!b.trackKey||!leader.audio.buffer||!follower.audio.buffer){this.notice('Дождись анализа и загрузки обоих треков для SYNC.');return false;}
    if(context!==follower.audio.context){this.notice('Обнови плеер и загрузи оба трека заново для общих аудиочасов.');return false;}
    const ratio=a.bpm/b.originalBpm;if(ratio<.92-.00001||ratio>1.08+.00001){this.notice('Для совпадения BPM нужен темп '+((ratio-1)*100).toFixed(1)+'%, за пределами ±8%.');return false;}
    const version=++this.version;
    try{
      await follower.prepareSync();await context.resume();if(version!==this.version)return false;
      const lead=leader.getVisualState(),follow=follower.getVisualState();if(lead.trackKey!==a.trackKey||follow.trackKey!==b.trackKey)return false;
      const clock=context.currentTime,when=clock+.012,reference=future(leader.getVisualState(clock),when-clock);
      const target=nearestBeat(follow,reference);
      if(target===null||target<0||target>=follow.duration){this.notice('Недостаточно места до края трека для SYNC.');return false;}
      const rate=lead.bpm/follow.originalBpm;follower.clearNudge();follower.setRate(rate);
      leader.audio.syncLocked=true;follower.audio.syncLocked=true;
      if(!leader.audio.usesBuffer)leader.audio.scheduleAt(reference.time,lead.rate,when,!lead.paused);
      follower.audio.scheduleAt(target,rate,when,!follow.paused);
      leader.syncAudioUI();follower.syncAudioUI();
      this.pair={master,follower:id,leaderKey:lead.trackKey,followerKey:follow.trackKey};this.guardUntil=when+.01;this.changed(this.pair);return true;
    }catch(error){this.notice(error.message||'Не удалось включить SYNC');return false;}
  }
  // A deliberate jump changes the musical section on this deck. Keep the
  // partner playing and carry its beat phase to the requested destination.
  jump(id, position, playing, beats=1){
    const pair=this.pair;
    if(!pair)return false;
    const deck=this.decks[id],other=this.decks[id===pair.master?pair.follower:pair.master];
    const clock=deck.audio.context.currentTime, here=deck.getVisualState(clock), ref=other.getVisualState(clock);
    if(here.trackKey!==(id===pair.master?pair.leaderKey:pair.followerKey)||!here.originalBpm||!ref.originalBpm)return false;
    const guide=shifted(ref,(pair.trimBeats||0)*(id===pair.follower?1:-1));
    const target=playing&&!ref.paused ? syncPosition(position,here.originalBpm,here.offset,guide,beats,here.duration) : position;
    if(target===null)return false;
    deck.audio.scheduleAt(target,here.rate,clock,playing);
    this.guardUntil=clock+.008;
    return true;
  }
  resumeHeldDeck(id,position){
    const pair=this.pair;
    if(!pair||(id!==pair.master&&id!==pair.follower))return false;
    const leader=this.decks[pair.master],follower=this.decks[pair.follower];
    const clock=leader.audio.context.currentTime;
    const a=leader.getVisualState(clock),b=follower.getVisualState(clock);
    if(a.trackKey!==pair.leaderKey||b.trackKey!==pair.followerKey||!a.originalBpm||!b.originalBpm)return false;
    const held=id===pair.master?a:b;
    if(!Number.isFinite(position)||position<0||position>=held.duration)return false;
    const leaderTime=id===pair.master?position:a.time;
    const followerTime=id===pair.follower?position:b.time;
    const difference=(followerTime-b.offset)*b.originalBpm/60-(leaderTime-a.offset)*a.originalBpm/60;
    pair.trimBeats=difference-Math.round(difference);
    pair.bending=false;
    this.decks[id].audio.scheduleAt(position,held.rate,clock,true);
    this.guardUntil=clock+.01;
    return true;
  }
  resumeDeck(id){
    if(!this.pair)return false;
    const deck=this.decks[id],other=this.decks[id===this.pair.master?this.pair.follower:this.pair.master];
    const clock=deck.audio.context.currentTime,here=deck.getVisualState(clock),ref=other.getVisualState(clock);
    if(!here.paused||ref.paused)return false;
    const guide=shifted(ref,(this.pair.trimBeats||0)*(id===this.pair.follower?1:-1));
    const target=nearestBeat(here,guide);
    if(target===null)return false;
    deck.audio.scheduleAt(target,here.rate,clock,true);
    return true;
  }
  update(now){
    if(!this.pair||now-this.lastUpdate<40)return;this.lastUpdate=now;
    const pair=this.pair,leader=this.decks[pair.master],follower=this.decks[pair.follower],context=leader.audio.context,clock=context.currentTime,a=leader.getVisualState(clock),b=follower.getVisualState(clock);
    if(a.trackKey!==pair.leaderKey||b.trackKey!==pair.followerKey){this.disable();return;}
    if(follower.isHolding()||leader.isHolding())return;
    const rate=a.originalBpm*leader.getValues().rate/b.originalBpm;
    if(!Number.isFinite(rate)||!a.originalBpm||!b.originalBpm||rate<.92-.00001||rate>1.08+.00001){this.notice('SYNC выключен: нужный темп вышел за ±8%.');this.disable();return;}
    const rateChanged=Math.abs(follower.getValues().rate-rate)>1e-7;
    if(rateChanged)follower.setRate(rate);
    if(a.paused||b.paused||leader.audio.context.currentTime<this.guardUntil)return;
    if(leader.isNudging()||follower.isNudging()){
      pair.bending=true;
      return;
    }
    if(pair.bending){
      const target=nearestBeat(b,a);
      if(target!==null)pair.trimBeats=(b.time-target)*b.originalBpm/60;
      pair.bending=false;
      this.changed(pair);
      return;
    }
    const guide=shifted(a,pair.trimBeats);
    const target=nearestBeat(b,guide);
    if(target===null||Math.abs(target-b.time)<(rateChanged ? .00025 : .004))return;
    const when=context.currentTime,reference=shifted(leader.getVisualState(when),pair.trimBeats);
    const corrected=nearestBeat(b,reference);
    if(corrected!==null&&corrected>=0&&corrected<b.duration){follower.audio.scheduleAt(corrected,rate,when,true);this.guardUntil=when+.01;}
  }
}
