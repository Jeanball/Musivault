import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import AboutSettings from './AboutSettings';
import { getVersion } from '../../api/system';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } })
}));
vi.mock('../../api/system', () => ({ getVersion: vi.fn() }));

const info = {
    version: '1.16.2',
    channel: 'dev',
    commitSha: '0e338c2dbeaef77e1f37a58b7d350b9d684f3a03',
    commitDate: '2026-11-28T12:00:00.000Z',
    dirty: true,
    environment: 'development'
};

describe('AboutSettings', () => {
    beforeEach(() => vi.clearAllMocks());

    it('shows the commit with the changes mark and the commit date', async () => {
        vi.mocked(getVersion).mockResolvedValue(info);

        render(<AboutSettings />);

        expect(await screen.findByText('0e338c2+changes')).toBeInTheDocument();
        expect(screen.getByText('settings.commitDate')).toBeInTheDocument();
        expect(screen.getByText('November 28, 2026')).toBeInTheDocument();
    });

    it('says unknown instead of inventing a commit or a date', async () => {
        vi.mocked(getVersion).mockResolvedValue({ ...info, commitSha: null, commitDate: null, dirty: false });

        render(<AboutSettings />);

        expect(await screen.findAllByText('settings.unknownValue')).toHaveLength(2);
        expect(screen.queryByText(/Invalid Date/)).not.toBeInTheDocument();
    });
});
