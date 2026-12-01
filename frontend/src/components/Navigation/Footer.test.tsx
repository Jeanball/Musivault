import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import Footer from './Footer';
import { getVersion } from '../../api/system';

vi.mock('../../api/system', () => ({ getVersion: vi.fn() }));

const info = {
    version: '1.16.2',
    channel: 'dev',
    commitSha: '0e338c2dbeaef77e1f37a58b7d350b9d684f3a03',
    commitDate: '2026-11-28T11:09:00.000Z',
    dirty: true,
    environment: 'development'
};

describe('Footer', () => {
    beforeEach(() => vi.clearAllMocks());

    it('shows which build a pre-release is', async () => {
        vi.mocked(getVersion).mockResolvedValue(info);

        render(<Footer />);

        expect(await screen.findByText('v1.16.2')).toBeInTheDocument();
        expect(screen.getByText('(dev · 0e338c2+changes · 2026-11-28)')).toBeInTheDocument();
    });

    it('shows only the version on a pinned release', async () => {
        vi.mocked(getVersion).mockResolvedValue({ ...info, channel: '1.16.2', dirty: false });

        render(<Footer />);

        expect(await screen.findByText('v1.16.2')).toBeInTheDocument();
        expect(screen.queryByText(/\(/)).not.toBeInTheDocument();
    });
});
