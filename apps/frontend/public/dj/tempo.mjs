export const RATE_MIN=.92,RATE_MAX=1.08,NUDGE_MAX=.08;
export const clampRate=value=>Math.max(RATE_MIN,Math.min(RATE_MAX,value));
export const effectiveRate=(base,nudge=0)=>clampRate(base*(1+nudge));
export const effectiveBpm=(original,base,nudge=0)=>Number.isFinite(original)&&original>0?original*effectiveRate(base,nudge):null;
const bpmDisplay = new Intl.NumberFormat('ru-RU', {minimumFractionDigits:2, maximumFractionDigits:2});
export function formatBpm(value) {
  return Number.isFinite(value) && value > 0 ? bpmDisplay.format(value) : '—';
}

export function estimateTapBpm(intervals, rate) {
  if (intervals.length < 3) return null;
  const sorted = [...intervals].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
  const consistent = sorted.filter(interval => Math.abs(interval - median) <= median * .15);
  if (consistent.length < 3) return null;
  const average = consistent.reduce((total, interval) => total + interval, 0) / consistent.length;
  const bpm = Math.round(6e6 / (average * rate)) / 100;
  return bpm >= 40 && bpm <= 300 ? bpm : null;
}
