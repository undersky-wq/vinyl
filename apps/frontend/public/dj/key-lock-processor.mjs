import {KeyLockDsp} from './key-lock-dsp.mjs?v=short-onset-protection';

class KeyLockProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      {name:'rate',defaultValue:1,minValue:.5,maxValue:2,automationRate:'k-rate'},
      {name:'enabled',defaultValue:0,minValue:0,maxValue:1,automationRate:'k-rate'},
    ];
  }

  constructor() {
    super();
    this.dsp=new KeyLockDsp(sampleRate);
  }

  process(inputs,outputs,parameters) {
    return this.dsp.process(inputs,outputs,parameters);
  }
}

registerProcessor('vinyl-key-lock',KeyLockProcessor);
