import SignalsmithStretch from './vendor/SignalsmithStretch.mjs?v=1.3.2';

export async function createSignalsmithKeyLock(context){
  const stretch=await SignalsmithStretch(context,{
    numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[2],channelCount:2,channelCountMode:'explicit',
  });
  try{
    await stretch.configure({blockMs:64,intervalMs:16,splitComputation:true});
    const latency=await stretch.latency();
    if(!Number.isFinite(latency)||latency<=0||latency>1)throw Error('Invalid stretch latency');
    await stretch.start();
    const input=context.createGain(),output=context.createGain();
    const delay=context.createDelay(1),dry=context.createGain(),wet=context.createGain();
    delay.delayTime.value=latency;
    wet.gain.value=0;
    input.connect(delay).connect(dry).connect(output);
    input.connect(stretch).connect(wet).connect(output);
    let active=false,shift=0;
    return {
      input,output,latency,
      setPitch(rate,enabled){
        const next=-12*Math.log2(rate),useStretch=enabled&&Math.abs(next)>.003;
        if(useStretch&&Math.abs(next-shift)>.0001){
          shift=next;
          void stretch.schedule({active:true,semitones:shift});
        }
        if(useStretch!==active){
          active=useStretch;
          const now=context.currentTime;
          dry.gain.setTargetAtTime(active?0:1,now,.008);
          wet.gain.setTargetAtTime(active?1:0,now,.008);
        }
      },
      dispose(){input.disconnect();stretch.disconnect();stretch.port.close();delay.disconnect();dry.disconnect();wet.disconnect();output.disconnect();},
    };
  }catch(error){
    stretch.disconnect();stretch.port.close();
    throw error;
  }
}
