import { Mp3Encoder } from '@breezystack/lamejs';

type EncoderInput =
  | { type: 'samples'; left: Int16Array; right: Int16Array }
  | { type: 'stop' };

self.addEventListener('message', ({ data }: MessageEvent<{ sampleRate: number; port: MessagePort }>) => {
  const { sampleRate, port } = data;
  const encoder = new Mp3Encoder(2, sampleRate, 320);
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let frames = 0;

  port.onmessage = ({ data: message }: MessageEvent<EncoderInput>) => {
    if (message.type === 'samples') {
      frames += message.left.length;
      const bytes = encoder.encodeBuffer(message.left, message.right);
      if (bytes.length) chunks.push(new Uint8Array(bytes));
      return;
    }

    if (frames) chunks.push(new Uint8Array(encoder.flush()));
    const blob = new Blob(chunks, { type: 'audio/mpeg' });
    chunks.length = 0;
    self.postMessage(blob);
    port.close();
  };
}, { once: true });
