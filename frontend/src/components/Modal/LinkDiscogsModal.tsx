import React, { useCallback, useEffect, useState } from 'react';
import { Disc3, Search, X } from 'lucide-react';
import { useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { lookup, searchDiscogsAlbums, type LookupType } from '../../api/discogs';
import type { CollectionItem } from '../../types/collection.types';
import type { DiscogsResult } from '../../types/discogs.types';
import { toastService } from '../../utils/toast';

interface LinkDiscogsModalProps {
  item: CollectionItem;
  onClose: () => void;
}

type SearchMode = 'text' | LookupType;

/**
 * Search Discogs for a manually added album and send the chosen master or orphan release
 * directly into the existing rematch flow (`?rematchItemId=...`).
 */
const LinkDiscogsModal: React.FC<LinkDiscogsModalProps> = ({ item, onClose }) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const initialQuery = `${item.album.artist} ${item.album.title}`.trim();
  const [mode, setMode] = useState<SearchMode>('text');
  const [query, setQuery] = useState(initialQuery);
  const [results, setResults] = useState<DiscogsResult[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);

  const runSearch = useCallback(async (searchQuery: string, searchMode: SearchMode) => {
    const trimmed = searchQuery.trim();
    if (!trimmed) return;
    if (searchMode === 'text' && trimmed.length < 3) {
      toastService.error(t('rematch.minChars'));
      return;
    }

    setIsLoading(true);
    setHasSearched(true);
    try {
      const hits = searchMode === 'text'
        ? await searchDiscogsAlbums(trimmed)
        : await lookup(trimmed, searchMode);
      setResults(hits);
    } catch (error) {
      console.error('Failed to search Discogs for manual album:', error);
      toastService.error(t('rematch.searchFailed'));
      setResults([]);
    } finally {
      setIsLoading(false);
    }
  }, [t]);

  // Run an initial search with the manual album's artist + title on mount.
  useEffect(() => {
    if (initialQuery.length >= 3) {
      void runSearch(initialQuery, 'text');
    }
  }, [initialQuery, runSearch]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void runSearch(query, mode);
  };

  const handleSelect = (result: DiscogsResult) => {
    const formatParam = encodeURIComponent(item.format.name);
    const target = result.type === 'master'
      ? `/app/master/${result.id}?rematchItemId=${item._id}&format=${formatParam}`
      : `/app/release/${result.id}?rematchItemId=${item._id}&format=${formatParam}`;
    onClose();
    navigate(target);
  };

  return (
    <dialog className="modal modal-open px-2 sm:px-4" onCancel={onClose}>
      <div className="modal-box max-w-2xl flex flex-col max-h-[85vh]">
        <div className="flex items-start justify-between gap-2 mb-3">
          <div>
            <h3 className="font-bold text-lg flex items-center gap-2">
              <Disc3 size={20} className="text-primary" />
              {t('album.linkToDiscogs')}
            </h3>
            <p className="text-xs text-base-content/70 mt-0.5">
              {item.album.artist} — {item.album.title} ({item.format.name})
            </p>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-sm btn-square"
            onClick={onClose}
            aria-label={t('common.cancel')}
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-2 mb-3">
          <select
            className="select select-bordered select-sm sm:w-40"
            value={mode}
            onChange={(e) => {
              const nextMode = e.target.value as SearchMode;
              setMode(nextMode);
              if (nextMode === 'catno' && item.album.labels?.[0]?.catno) {
                setQuery(item.album.labels[0].catno);
              } else if (nextMode === 'text') {
                setQuery(initialQuery);
              } else {
                setQuery('');
              }
            }}
            aria-label={t('album.linkSearchMode')}
          >
            <option value="text">{t('album.linkSearchByText')}</option>
            <option value="catno">{t('album.linkSearchByCatno')}</option>
            <option value="discogsId">{t('album.linkSearchById')}</option>
          </select>

          <div className="join flex-1">
            <input
              type="text"
              className="input input-bordered input-sm join-item flex-1"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('rematch.searchPlaceholder')}
              autoFocus
            />
            <button type="submit" className="btn btn-primary btn-sm join-item" disabled={isLoading || !query.trim()}>
              {isLoading ? <span className="loading loading-spinner loading-xs" /> : <Search size={15} />}
              {t('nav.search')}
            </button>
          </div>
        </form>

        <p className="text-xs text-base-content/60 mb-2">{t('album.linkToDiscogsHint')}</p>

        <div className="overflow-y-auto flex-1 min-h-40 border border-base-300 rounded-box">
          {isLoading ? (
            <div className="flex justify-center items-center py-12">
              <span className="loading loading-spinner loading-md" />
            </div>
          ) : results.length === 0 ? (
            <div className="text-center py-10 px-4 text-sm text-base-content/60">
              {hasSearched ? t('rematch.noResults') : t('rematch.minChars')}
            </div>
          ) : (
            <ul className="divide-y divide-base-300">
              {results.map((result) => {
                const details = [
                  result.year,
                  result.format?.slice(0, 3).join(', '),
                  result.label,
                  result.catno && result.catno.toLowerCase() !== 'none' ? result.catno : '',
                  result.country,
                ].filter(Boolean).join(' · ');

                return (
                  <li key={`${result.type}-${result.id}`}>
                    <button
                      type="button"
                      onClick={() => handleSelect(result)}
                      className="w-full p-2.5 flex items-center gap-3 text-left hover:bg-base-200 transition-colors cursor-pointer"
                    >
                      <img
                        src={result.thumb || '/placeholder-album.svg'}
                        alt={result.title}
                        className="w-12 h-12 object-cover rounded border border-base-300 shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="font-medium text-sm truncate">{result.title}</p>
                        {details && (
                          <p className="text-xs text-base-content/60 truncate">{details}</p>
                        )}
                      </div>
                      <span className="badge badge-ghost badge-xs shrink-0">
                        {result.type === 'master' ? t('album.discogsMaster') : t('album.discogsRelease')}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="modal-action mt-3">
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
            {t('common.cancel')}
          </button>
        </div>
      </div>
      <form method="dialog" className="modal-backdrop">
        <button type="button" onClick={onClose}>{t('common.cancel')}</button>
      </form>
    </dialog>
  );
};

export default LinkDiscogsModal;
