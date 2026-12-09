import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync('src/app.css', 'utf8');

function token(name: string): string {
  const value = css.match(new RegExp(`${name}:\\s*(#[\\da-f]{6});`, 'i'))?.[1];
  expect(value, name).toBeDefined();
  return value!;
}

function contrast(foreground: string, background: string): number {
  const luminance = (hex: string): number => {
    const [r, g, b] = [1, 3, 5].map((offset) => {
      const channel = parseInt(hex.slice(offset, offset + 2), 16) / 255;
      return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const a = luminance(foreground);
  const b = luminance(background);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

describe('dark palette from the design', () => {
  it('uses the design colours', () => {
    expect(token('--bg-color')).toBe('#111214');
    expect(token('--surface-color')).toBe('#1c1d21');
    expect(token('--text-color')).toBe('#f2f2f2');
    expect(token('--text-secondary')).toBe('#b4b6bb');
    expect(token('--primary-color')).toBe('#ffb224');
    expect(css).toContain('color-scheme: dark');
    expect(css).not.toContain('prefers-color-scheme');
  });

  it.each([
    ['--text-color', '--bg-color'],
    ['--text-color', '--surface-color'],
    ['--text-color', '--surface-raised'],
    ['--text-secondary', '--bg-color'],
    ['--text-secondary', '--surface-color'],
    ['--text-on-primary', '--primary-color'],
    ['--primary-color', '--surface-color'],
    ['--error', '--bg-color'],
    ['--error', '--surface-color'],
    ['--success', '--bg-color'],
  ])('keeps %s on %s at 4.5:1 or better', (foreground, background) => {
    expect(contrast(token(foreground), token(background))).toBeGreaterThanOrEqual(4.5);
  });
});
