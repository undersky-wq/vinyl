const blockSize = 1152 * 4;

class RecordingPcm extends AudioWorkletProcessor {
  constructor() {
    super();
    this.offset = 0;
    this.left = new Int16Array(blockSize);
    this.right = new Int16Array(blockSize);
    this.port.onmessage = ({data}) => {
      if (data.type === 'connect') this.encoder = data.port;
      if (data.type === 'stop' && this.encoder) {
        this.sendBlock();
        this.encoder.postMessage({type: 'stop'});
        this.encoder.close();
        this.encoder = null;
        this.stopped = true;
      }
    };
  }

  sendBlock() {
    if (!this.offset) return;
    const left = this.left.subarray(0, this.offset);
    const right = this.right.subarray(0, this.offset);
    this.encoder.postMessage({type: 'samples', left, right}, [left.buffer, right.buffer]);
    this.offset = 0;
    this.left = new Int16Array(blockSize);
    this.right = new Int16Array(blockSize);
  }

  process([channels], [silentOutput]) {
    if (!this.encoder) return !this.stopped;
    const [left, right = left] = channels;
    for (let frame = 0; frame < silentOutput[0].length; frame++) {
      this.left[this.offset] = Math.max(-32768, Math.min(32767, (left?.[frame] ?? 0) * 32768));
      this.right[this.offset] = Math.max(-32768, Math.min(32767, (right?.[frame] ?? 0) * 32768));
      if (++this.offset === blockSize) this.sendBlock();
    }
    return true;
  }
}

registerProcessor('vinyl-recording-pcm', RecordingPcm);
