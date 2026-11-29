import {mixOutput} from './audio-context.mjs?v=standard-eq';

const workletModules = new WeakMap();

export async function startMp3Capture(context, createEncoder, signal, onError) {
  if (!workletModules.has(context)) {
    const loading = context.audioWorklet.addModule(new URL('./recording-pcm.mjs?v=mp3', import.meta.url));
    workletModules.set(context, loading);
    void loading.catch(() => workletModules.delete(context));
  }
  await workletModules.get(context);
  signal.throwIfAborted();

  const worklet = new AudioWorkletNode(context, 'vinyl-recording-pcm', {
    channelCount: 2,
    channelCountMode: 'explicit',
    outputChannelCount: [1],
  });
  const encoder = createEncoder();
  const source = mixOutput(context);
  const channel = new MessageChannel();
  let resolveFile;
  let failFile;
  let stopTimeout;
  let connected = false;
  let closed = false;

  function disconnect() {
    if (closed) return;
    closed = true;
    clearTimeout(stopTimeout);
    if (connected) source.disconnect(worklet);
    worklet.disconnect();
    worklet.port.close();
    channel.port1.close();
    channel.port2.close();
    encoder.terminate();
  }

  function fail() {
    const error = new Error('MP3 encoding failed');
    if (failFile) failFile(error);
    else onError();
  }

  signal.addEventListener('abort', () => {
    disconnect();
    failFile?.(signal.reason);
  }, { once: true });
  encoder.onerror = fail;
  encoder.onmessageerror = fail;
  worklet.onprocessorerror = fail;
  encoder.onmessage = ({data}) => {
    clearTimeout(stopTimeout);
    if (data instanceof Blob) resolveFile?.(data);
    else fail();
  };

  try {
    encoder.postMessage({sampleRate: context.sampleRate, port: channel.port1}, [channel.port1]);
    worklet.port.postMessage({type: 'connect', port: channel.port2}, [channel.port2]);
    source.connect(worklet);
    connected = true;
    worklet.connect(context.destination);
  } catch (error) {
    disconnect();
    throw error;
  }

  return {
    stop() {
      return new Promise((resolve, reject) => {
        signal.throwIfAborted();
        resolveFile = resolve;
        failFile = reject;
        stopTimeout = setTimeout(fail, 30000);
        worklet.port.postMessage({type: 'stop'});
      });
    },
  };
}
