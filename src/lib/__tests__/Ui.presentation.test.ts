import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import InitializationGate from '../InitializationGate.svelte';

const source = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8');

describe('presentation contract', () => {
  it('uses the design type, dark ground, safe areas and reduced motion', () => {
    const css = source('../../app.css');
    const shell = source('../ui/EditorShell.svelte');
    expect(css).toContain('font-family: Inter');
    expect(css).toContain('--bg-color: #111214');
    expect(shell).toContain('safe-area-inset-top');
    expect(shell).toContain('safe-area-inset-bottom');
    expect(css).toContain('prefers-reduced-motion: reduce');
    expect(css).toMatch(/button \{[^}]*min-height: 44px/);
  });

  it('anchors diagnostics to a safe-area-aware bottom sheet', () => {
    const dialog = source('../DiagnosticsReportDialog.svelte');
    expect(dialog).toContain('safe-area-inset-bottom');
    expect(dialog).toContain('bottom: 0');
    expect(dialog).not.toContain('top: 50%');
  });

  it('keeps progress fills compact and primary actions touch sized', () => {
    const status = source('../ui/ProcessingStatus.svelte');
    const css = source('../../app.css');
    const progressFill = status.match(/\.progress-fill\s*\{([^}]+)\}/)?.[1];
    const primaryButton = css.match(/button\.primary\s*\{([^}]+)\}/)?.[1];
    expect(progressFill).toContain('height: 100%');
    expect(progressFill).not.toContain('min-height');
    expect(progressFill).not.toContain('padding');
    expect(primaryButton).toContain('background: var(--primary-color)');
  });

  it('matches installed app chrome to the dark ground', () => {
    expect(source('../../../index.html')).toContain('viewport-fit=cover');
    expect(source('../../../index.html')).toContain('name="theme-color"');
    expect(source('../../../index.html')).toContain('content="#111214"');
    expect(source('../../../vite.config.ts')).toContain("theme_color: '#111214'");
  });

  it('keeps initialization copy to progress and actions', () => {
    render(InitializationGate, { props: { state: 'running', steps: [], failure: null } });
    expect(screen.getByRole('heading', { name: 'Preparing' })).toBeInTheDocument();
    expect(screen.queryByText('Startup checks must pass before conversion can begin.')).not.toBeInTheDocument();
    expect(screen.getByTestId('runtime-init-loading')).toHaveTextContent('Loading');
  });
});
