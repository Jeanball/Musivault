import { describe, expect, it, vi } from 'vitest';
import { createBuildInfoReader } from './buildInfo';

const SHA = '0e338c2dbeaef77e1f37a58b7d350b9d684f3a03';
const unknown = { commitSha: null, commitDate: null, dirty: false };

/** Fake Git: a commit made at 23:30 in UTC-5, and a working tree given by `status`. */
const fakeGit = (status = '') =>
  vi.fn(async (args: string[]) => (args.includes('status') ? status : `${SHA}\n2026-11-28T23:30:00-05:00\n`));

const noGit = () => vi.fn(async (): Promise<string> => { throw new Error('spawn git ENOENT'); });

describe('createBuildInfoReader', () => {
  it('uses the values from the environment, with the date in UTC, without running Git', async () => {
    const runGit = fakeGit();
    const read = createBuildInfoReader({ env: { COMMIT_SHA: SHA, BUILD_DATE: '2026-11-30T19:59:50-05:00' }, runGit });

    await expect(read()).resolves.toEqual({ commitSha: SHA, commitDate: '2026-12-01T00:59:50.000Z', dirty: false });
    expect(runGit).not.toHaveBeenCalled();
  });

  it.each(['', 'unknown', 'dev', undefined])('treats a commit of %j as not given', async (value) => {
    const read = createBuildInfoReader({ env: { NODE_ENV: 'production', COMMIT_SHA: value }, runGit: noGit() });

    await expect(read()).resolves.toEqual(unknown);
  });

  it.each(['', 'unknown', 'not a date', undefined])('reports a date of %j as unknown, never as now', async (value) => {
    const read = createBuildInfoReader({ env: { COMMIT_SHA: SHA, BUILD_DATE: value }, runGit: noGit() });

    await expect(read()).resolves.toEqual({ commitSha: SHA, commitDate: null, dirty: false });
  });

  it('asks Git for the commit and its date outside production', async () => {
    const read = createBuildInfoReader({ env: {}, runGit: fakeGit() });

    await expect(read()).resolves.toEqual({ commitSha: SHA, commitDate: '2026-11-29T04:30:00.000Z', dirty: false });
  });

  it('flags uncommitted changes', async () => {
    const read = createBuildInfoReader({ env: {}, runGit: fakeGit(' M backend/src/server.ts\n') });

    await expect(read()).resolves.toMatchObject({ dirty: true });
  });

  it('never runs Git in production', async () => {
    const runGit = fakeGit();
    const read = createBuildInfoReader({ env: { NODE_ENV: 'production' }, runGit });

    await expect(read()).resolves.toEqual(unknown);
    expect(runGit).not.toHaveBeenCalled();
  });

  it('reports unknown when Git or the repository is missing', async () => {
    const read = createBuildInfoReader({ env: {}, runGit: noGit() });

    await expect(read()).resolves.toEqual(unknown);
  });

  it('caches Git for a few seconds, then picks up a new state', async () => {
    let time = 1_000;
    let status = '';
    const runGit = vi.fn(async (args: string[]) => (args.includes('status') ? status : `${SHA}\n2026-11-28T10:00:00Z\n`));
    const read = createBuildInfoReader({ env: {}, runGit, now: () => time, ttlMs: 5_000 });

    await Promise.all([read(), read()]);
    status = ' M README.md\n';
    time += 4_999;
    await expect(read()).resolves.toMatchObject({ dirty: false });
    expect(runGit).toHaveBeenCalledTimes(2);

    time += 1;
    await expect(read()).resolves.toMatchObject({ dirty: true });
    expect(runGit).toHaveBeenCalledTimes(4);
  });
});
