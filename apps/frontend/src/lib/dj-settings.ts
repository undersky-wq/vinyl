import type { DjLoadSettings } from '../types';

export function normalizeDjLoadSettings(settings?: Partial<DjLoadSettings> | null): DjLoadSettings {
  const strength = settings?.djAutoGainStrength;
  return {
    djAutoKeyLock: settings?.djAutoKeyLock === true,
    djAutoGain: settings?.djAutoGain !== false,
    djAutoGainStrength: typeof strength === 'number' && Number.isInteger(strength) && strength >= 0 && strength <= 100
      ? strength : 100,
  };
}
