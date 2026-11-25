export const RATE_MIN=.92,RATE_MAX=1.08,NUDGE_MAX=.08;
export const clampRate=value=>Math.max(RATE_MIN,Math.min(RATE_MAX,value));
export const effectiveRate=(base,nudge=0)=>clampRate(base*(1+nudge));
export const effectiveBpm=(original,base,nudge=0)=>Number.isFinite(original)&&original>0?original*effectiveRate(base,nudge):null;
const bpmDisplay = new Intl.NumberFormat('ru-RU', {minimumFractionDigits:2, maximumFractionDigits:2});
export function formatBpm(value) {
  return Number.isFinite(value) && value > 0 ? bpmDisplay.format(value) : '—';
}
