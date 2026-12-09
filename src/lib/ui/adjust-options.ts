/** The encoder's quality levels, unchanged from the earlier Quality select. */
export const QUALITY_OPTIONS = [
  { label: 'Low', value: 0.5 },
  { label: 'Medium', value: 0.75 },
  { label: 'High', value: 0.95 },
  { label: 'Lossless', value: 1.0 },
] as const;

export const DEFAULT_QUALITY = 0.95;
export const DEFAULT_ROTATION = 0;

export function qualityLabel(value: number): string {
  return QUALITY_OPTIONS.find((option) => option.value === value)?.label ?? String(value);
}

export interface SettingsValues {
  quality: number;
  stripExif: boolean;
  discardGainMap: boolean;
  backendPreference: string;
  checkpointing: string;
  /** null when the browser has no wake lock. */
  keepScreenAwake: boolean | null;
}
