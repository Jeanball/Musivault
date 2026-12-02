import { describe, expect, it } from 'vitest';
import { buildLabel, commitLabel, isStableBuild } from './buildInfo';
import type { VersionInfo } from '../types/system.types';

const info = (overrides: Partial<VersionInfo> = {}): VersionInfo => ({
    version: '1.16.2',
    channel: 'dev',
    commitSha: '0e338c2dbeaef77e1f37a58b7d350b9d684f3a03',
    commitDate: '2026-11-28T11:09:00.000Z',
    dirty: false,
    environment: 'development',
    ...overrides
});

describe('isStableBuild', () => {
    it.each(['latest', 'stable', '', undefined, '1.16.2', '1.16', 'v1.16.2'])('is stable on channel %j', (channel) => {
        expect(isStableBuild(info({ channel }))).toBe(true);
    });

    it.each(['dev', 'nightly', 'develop', 'beta', 'sha-02929ce', 'pr-73', '1.17.0-beta.1'])('is pre-release on channel %j', (channel) => {
        expect(isStableBuild(info({ channel }))).toBe(false);
    });

    it('is pre-release when the app version has a pre-release suffix', () => {
        expect(isStableBuild(info({ version: '1.17.0-beta.1', channel: 'latest' }))).toBe(false);
    });
});

describe('commitLabel', () => {
    it('shortens the commit and keeps the changes mark', () => {
        expect(commitLabel(info())).toBe('0e338c2');
        expect(commitLabel(info({ dirty: true }))).toBe('0e338c2+changes');
    });

    it('has nothing to show without a commit', () => {
        expect(commitLabel(info({ commitSha: null, dirty: true }))).toBeNull();
    });
});

describe('buildLabel', () => {
    it('shows channel, commit and the UTC day', () => {
        expect(buildLabel(info({ commitDate: '2026-11-30T23:59:59.000Z' }))).toBe('dev · 0e338c2 · 2026-11-30');
    });

    it('leaves out what is unknown', () => {
        expect(buildLabel(info({ commitSha: null, commitDate: null }))).toBe('dev');
        expect(buildLabel(info({ commitDate: 'unknown' }))).toBe('dev · 0e338c2');
    });

    it('copes with a backend that does not send the new fields', () => {
        expect(buildLabel({ version: '1.16.2', channel: 'nightly', environment: 'production' } as VersionInfo)).toBe('nightly');
    });

    it('is empty for a stable build', () => {
        expect(buildLabel(info({ channel: 'latest' }))).toBeNull();
    });
});
