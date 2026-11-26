// Compact stereo waveform. Store an amplitude and three band energies per bin.
export async function waveformBands(buffer, stillCurrent = () => true, reportProgress) {
  const channels = Array.from({length: buffer.numberOfChannels}, (_, i) => buffer.getChannelData(i));
  const count = Math.max(1, Math.ceil(buffer.duration * 200));
  const peaks = new Uint8Array(count * 4);
  const bass = new Float64Array(channels.length), body = new Float64Array(channels.length);
  const lo = 1 - Math.exp(-2 * Math.PI * 190 / buffer.sampleRate);
  const mid = 1 - Math.exp(-2 * Math.PI * 2400 / buffer.sampleRate);
  for (let bin = 0; bin < count; bin++) {
    const start = Math.floor(bin * buffer.length / count), end = Math.floor((bin + 1) * buffer.length / count);
    let peak = 0, low = 0, middle = 0, high = 0;
    for (let ch = 0; ch < channels.length; ch++) {
      const data = channels[ch];
      let l = bass[ch], m = body[ch];
      for (let i = start; i < end; i++) {
        const s = data[i]; l += lo * (s-l); m += mid * (s-m);
        peak = Math.max(peak, Math.abs(s));
        low += l*l; middle += (m-l)*(m-l); high += (s-m)*(s-m);
      }
      bass[ch] = l; body[ch] = m;
    }
    const scale = 255 / Math.sqrt(Math.max(1, (end-start)*channels.length));
    const at = bin * 4;
    peaks[at] = Math.min(255, peak * 255);
    peaks[at+1] = Math.min(255, Math.sqrt(low) * scale);
    peaks[at+2] = Math.min(255, Math.sqrt(middle) * scale);
    peaks[at+3] = Math.min(255, Math.sqrt(high) * scale);
    if (bin % 2048 === 2047) {
      reportProgress?.(Math.floor(100 * (bin + 1) / count));
      await new Promise(resolve => setTimeout(resolve, 0));
      if (!stillCurrent()) return null;
    }
  }
  return peaks;
}

export function paintSpectrum(c, width, height, start, span, duration, peaks, loop) {
  if (!peaks?.length || !duration || width <= 0) return;
  const count = peaks.length / 4;
  const columnDuration = 2 * span / width;
  const firstColumn = Math.max(0, Math.floor(start / columnDuration));
  const lastColumn = Math.ceil(Math.min(duration, start + span) / columnDuration);
  for (let column = firstColumn; column < lastColumn; column++) {
    const time = column * columnDuration;
    const x = (time - start) / span * width;
    const from = Math.floor(time * count / duration);
    const to = Math.min(count, Math.ceil((time + columnDuration) * count / duration));
    let top = 0, lo = 0, mid = 0, hi = 0;
    for (let bin = from; bin < to; bin++) {
      const i = bin * 4;
      top = Math.max(top, peaks[i]);
      // Quieter bins should not wash out the color of a nearby attack.
      const weight=peaks[i]/255;
      lo += peaks[i+1]*weight; mid += peaks[i+2]*weight; hi += peaks[i+3]*weight;
    }
    if (!top) continue;
    mid *= 1.15; hi *= 1.25;
    const total = lo + mid + hi || 1;
    const trebleShare=hi/total;
    const peak=top/255;
    const size=Math.max(1,peak**1.55*(1-.28*trebleShare)*(height-5));
    // Emphasize the dominant band without abrupt color switches.
    const bassColor=lo/total;
    const midColor=Math.sqrt(mid/total);
    const trebleColor=Math.sqrt(trebleShare);
    const colorTotal=bassColor+midColor+trebleColor||1;
    const columnCenter=time+columnDuration/2;
    const inLoop=loop&&columnCenter>=loop.start&&columnCenter<loop.end;
    const red = inLoop ? 66 : Math.round((255*bassColor+224*midColor+52*trebleColor)/colorTotal);
    const green = inLoop ? 226 : Math.round((83*bassColor+66*midColor+184*trebleColor)/colorTotal);
    const blue = inLoop ? 106 : Math.round((36*bassColor+255*midColor+255*trebleColor)/colorTotal);
    const y = (height-size)/2;
    const gradient = c.createLinearGradient(0,y,0,y+size);
    const color = (r,g,b,alpha) => 'rgba('+r+','+g+','+b+','+alpha+')';
    gradient.addColorStop(0,color(red,green,blue,.84));
    // Let a mid-band attack show through the bass color at the center.
    const midAccent=inLoop?0:Math.min(.9,midColor*1.25);
    const highAccent=inLoop?0:Math.min(.9,trebleColor*1.4);
    const density=inLoop?0:Math.min(1,(lo+mid+hi)/(255*(to-from)))*Math.min(1,8*Math.min(lo,mid,hi)/total);
    const center=(value,middle,high)=>Math.round(((value+(middle-value)*midAccent)*(1-highAccent)+high*highAccent)*(1-density)+248*density);
    gradient.addColorStop(.5,color(
      center(red,224,80),
      center(green,66,200),
      center(blue,255,255),1));
    gradient.addColorStop(1,color(red,green,blue,.84));
    c.fillStyle=gradient;
    c.fillRect(x,y,2,size);
  }
}
