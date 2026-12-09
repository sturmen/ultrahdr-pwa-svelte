import { describe, expect, it } from 'vitest';
import {
  buildPipelineBreadcrumbPayload,
  buildPipelineBreadcrumbSummary,
  pipelineBreadcrumbKey,
  shouldRecordPipelineBreadcrumb,
} from '../processor/pipeline-breadcrumbs.ts';

describe('pipeline breadcrumbs', () => {
  it('summarizes a pipeline event into bounded fields', () => {
    expect(
      buildPipelineBreadcrumbSummary({
        phase: 'stage-progress',
        stage: 'generate-gain-map',
        substage: '',
        note: 'tile 2/4',
        stageProgress: '50',
        elapsedMs: 12,
      }),
    ).toEqual({
      phase: 'stage-progress',
      stage: 'generate-gain-map',
      substage: null,
      note: 'tile 2/4',
      stageProgress: 50,
      elapsedMs: 12,
    });
    expect(buildPipelineBreadcrumbSummary(undefined)).toEqual({
      phase: null,
      stage: null,
      substage: null,
      note: null,
      stageProgress: null,
      elapsedMs: null,
    });
  });

  it('records lifecycle phases and substages but not plain progress ticks', () => {
    const progress = buildPipelineBreadcrumbSummary({ phase: 'stage-progress', stage: 's' });
    const substage = buildPipelineBreadcrumbSummary({ phase: 'stage-progress', substage: 'x' });
    const start = buildPipelineBreadcrumbSummary({ phase: 'stage-start' });
    expect(shouldRecordPipelineBreadcrumb(progress)).toBe(false);
    expect(shouldRecordPipelineBreadcrumb(substage)).toBe(true);
    expect(shouldRecordPipelineBreadcrumb(start)).toBe(true);
  });

  it('keys events so duplicates can be skipped and GMNet fields change the key', () => {
    const event = { phase: 'stage-start', stage: 'a', gmnetMemoryMode: 'checkpointed' };
    const summary = buildPipelineBreadcrumbSummary(event);
    const key = pipelineBreadcrumbKey(event, summary);
    expect(pipelineBreadcrumbKey({ ...event }, summary)).toBe(key);
    expect(
      pipelineBreadcrumbKey({ ...event, gmnetMemoryMode: 'in-memory' }, summary),
    ).not.toBe(key);
  });

  it('builds an error-severity payload for pipeline errors', () => {
    const event = {
      phase: 'pipeline-error',
      pipelineId: 'p1',
      fileIndex: 1,
      totalFiles: 2,
      error: { message: 'boom' },
    };
    const payload = buildPipelineBreadcrumbPayload(event, buildPipelineBreadcrumbSummary(event));
    expect(payload).toMatchObject({
      type: 'pipeline-breadcrumb',
      phase: 'pipeline-error',
      severity: 'error',
      pipelineId: 'p1',
      fileIndex: 1,
      totalFiles: 2,
      error: { message: 'boom' },
      processingPath: null,
    });
  });

  it('uses info severity for non-error phases', () => {
    const event = { phase: 'stage-complete' };
    expect(
      buildPipelineBreadcrumbPayload(event, buildPipelineBreadcrumbSummary(event)).severity,
    ).toBe('info');
  });
});
