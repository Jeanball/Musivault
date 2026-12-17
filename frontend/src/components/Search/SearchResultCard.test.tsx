import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import SearchResultCard from './SearchResultCard';
import type { DiscogsResult } from '../../types/discogs.types';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (key: string) => key })
}));

const result: DiscogsResult = { id: 1, type: 'master', title: 'Carnivore - Carnivore', thumb: '', year: '1985' };

describe('SearchResultCard ownership', () => {
    it('shows no badge by default', () => {
        render(<SearchResultCard result={result} onShowDetails={vi.fn()} />);

        expect(screen.queryByTestId('owned-badge')).not.toBeInTheDocument();
    });

    it('says a release is in the collection', () => {
        render(<SearchResultCard result={result} onShowDetails={vi.fn()} ownership={{ kind: 'owned', count: 1 }} />);

        expect(screen.getByTestId('owned-badge')).toHaveTextContent('wantlist.inCollection');
    });

    it('says an album or another pressing is owned, as a guess', () => {
        const { rerender } = render(<SearchResultCard result={result} onShowDetails={vi.fn()} ownership={{ kind: 'album', count: 2 }} />);
        expect(screen.getByTestId('owned-badge')).toHaveTextContent('ownership.youOwn');
        expect(screen.getByTestId('owned-badge')).toHaveAttribute('title', 'ownership.guessHint');

        rerender(<SearchResultCard result={result} onShowDetails={vi.fn()} ownership={{ kind: 'other', count: 1 }} />);
        expect(screen.getByTestId('owned-badge')).toHaveTextContent('wantlist.otherPressing');
    });
});
