<script module lang="ts">
  import { readFileSync } from 'node:fs';
  import { describe, expect, it } from 'vitest';

  const source = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8');
  const css = source('../../app.css');
  const processor = source('../ImageProcessor.svelte');
  const settings = source('../FloatingSettingsButton.svelte');
  const light = css.split('@media (prefers-color-scheme: dark)')[0];
  const dark = css.match(/@media \(prefers-color-scheme: dark\)\s*\{\s*:root\s*\{([^}]+)\}/)?.[1] ?? '';

  function token(name: string, darkMode: boolean): string {
    const declaration = new RegExp(`${name}:\\s*([^;]+);`);
    return (darkMode ? dark.match(declaration)?.[1] : undefined)
      ?? light.match(declaration)?.[1] ?? '';
  }

  function contrast(foreground: string, background: string): number {
    const luminance = (hex: string): number => {
      expect(hex).toMatch(/^#[\da-f]{6}$/i);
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

  describe.each([false, true])('control color tokens (dark=%s)', (darkMode) => {
    it('gives the selected segment a distinct, readable pill', () => {
      const rule = processor.match(/\.tab-btn\[aria-selected="true"\]\s*\{([^}]+)\}/)?.[1];
      expect(rule).toContain('background: var(--surface-selected)');
      expect(rule).toContain('color: var(--text-color)');
      expect(token('--surface-selected', darkMode)).toBe(darkMode ? '#636366' : '#ffffff');
      expect(contrast(token('--text-color', darkMode), token('--surface-selected', darkMode))).toBeGreaterThanOrEqual(4.5);
    });

    it('keeps Add Images secondary buttons opaque and readable', () => {
      const rule = processor.match(/button\.secondary\s*\{([^}]+)\}/)?.[1];
      expect(rule).toContain('background-color: var(--surface-muted)');
      expect(rule).toContain('color: var(--text-color)');
      expect(token('--surface-muted', darkMode)).toBe(darkMode ? '#2c2c2e' : '#ededf2');
      expect(contrast(token('--text-color', darkMode), token('--surface-muted', darkMode))).toBeGreaterThanOrEqual(4.5);
    });

    it('gives settings an opaque elevated surface with a readable icon', () => {
      const rule = settings.match(/\.floating-gear\s*\{([^}]+)\}/)?.[1];
      expect(rule).toContain('background: var(--surface-raised)');
      expect(rule).toContain('color: var(--text-link)');
      expect(token('--surface-raised', darkMode)).toBe(darkMode ? '#2c2c2e' : '#ffffff');
      expect(contrast(token('--text-link', darkMode), token('--surface-raised', darkMode))).toBeGreaterThanOrEqual(4.5);
    });
  });
</script>
