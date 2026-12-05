import React, { useCallback, useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { ExternalLink } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { applyDiscogsSelection, getDiscogsReport, startDiscogsCheck, stopDiscogsApply } from '../../api/discogsSync';
import { refreshItemFromDiscogs } from '../../api/collection';
import { useCollectionData } from '../../hooks/collection/useCollectionData';
import { toastService } from '../../utils/toast';
import type { DiscogsApplySelection, DiscogsReportFlag, DiscogsReportUpdated, DiscogsSyncReport } from '../../types/discogsAccount.types';
import DiscogsApplyStatus from './DiscogsApplyStatus';
import { useDiscogsPending } from '../../context/DiscogsPendingContext';

const POLL_MS = 2000;
/** Rows rendered per section; the counts above always show the full numbers. */
const MAX_ROWS = 100;

interface RowProps {
    artist: string;
    title: string;
    detail?: string;
    /** Discogs release to open, when the row has one. */
    discogsId?: number;
    /** Rows that can be applied have a checkbox; the others are for information. */
    checked?: boolean;
    /** The row can't be ticked yet; `detail` says why. */
    disabled?: boolean;
    onToggle?: () => void;
    /** A button at the end of the row. */
    action?: React.ReactNode;
}

const Row: React.FC<RowProps> = ({ artist, title, detail, discogsId, checked, disabled, onToggle, action }) => {
    const { t } = useTranslation();
    return (
        <li className="py-1 text-sm flex items-center gap-2">
            {onToggle && (
                <input
                    type="checkbox"
                    className="checkbox checkbox-sm"
                    checked={!!checked}
                    disabled={disabled}
                    onChange={onToggle}
                    aria-label={`${artist} — ${title}`}
                />
            )}
            <span className="min-w-0">
                <span className="font-medium">{artist}</span> — {title}
                {detail && <span className="text-base-content/50"> · {detail}</span>}
            </span>
            {discogsId && (
                <a
                    href={`https://www.discogs.com/release/${discogsId}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="link link-hover shrink-0 text-base-content/60"
                    aria-label={t('discogsCheck.openOnDiscogs')}
                    title={t('discogsCheck.openOnDiscogs')}
                >
                    <ExternalLink size={13} />
                </a>
            )}
            {action && <span className="ml-auto shrink-0 pl-2">{action}</span>}
        </li>
    );
};

const FLAG_TEXT: Record<DiscogsReportFlag['kind'], string> = {
    possibleMove: 'discogsCheck.flagPossibleMove',
    possibleDuplicate: 'discogsCheck.flagPossibleDuplicate',
    sharedRelease: 'discogsCheck.flagSharedRelease'
};

const UPDATED_FIELD_TEXT: Record<DiscogsReportUpdated['fields'][number], string> = {
    title: 'discogsCheck.fieldTitle',
    artist: 'discogsCheck.fieldArtist',
    year: 'discogsCheck.fieldYear',
    genres: 'discogsCheck.fieldGenres',
    styles: 'discogsCheck.fieldStyles',
    labels: 'discogsCheck.fieldLabels'
};

/** A flagged record: what it may be, with both releases to look at. Information only. */
const FlagRow: React.FC<{ flag: DiscogsReportFlag }> = ({ flag }) => {
    const { t } = useTranslation();
    const from = flag.item.discogsId;
    const to = flag.release.releaseId;
    return (
        <li className="py-1 text-sm">
            <span className="font-medium">{flag.item.artist}</span> — {flag.item.title}
            <span className="block text-base-content/60">{t(FLAG_TEXT[flag.kind], { from, to })}</span>
            <span className="flex gap-3">
                {[from, to].map(id => id && (
                    <a
                        key={id}
                        href={`https://www.discogs.com/release/${id}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="link link-hover inline-flex items-center gap-1 text-xs text-base-content/60"
                        title={t('discogsCheck.openOnDiscogs')}
                    >
                        {id} <ExternalLink size={12} />
                    </a>
                ))}
            </span>
        </li>
    );
};

interface SectionProps {
    title: string;
    hint: string;
    count: number;
    children: React.ReactNode[];
    /** Set for sections whose rows can be ticked: how many are, and the buttons to tick or untick them all. */
    selected?: number;
    onSelectAll?: () => void;
    onSelectNone?: () => void;
    /** Rows past the cap have buttons, so they must be reachable too. */
    revealable?: boolean;
    /** A button for the whole section, shown under the hint. */
    action?: React.ReactNode;
}

const Section: React.FC<SectionProps> = ({ title, hint, count, children, selected, onSelectAll, onSelectNone, revealable, action }) => {
    const { t } = useTranslation();
    const [showAll, setShowAll] = useState(false);
    if (count === 0) return null;
    // Rows past the cap have ticks too (new ones start ticked), so they can be revealed to change them.
    const tickable = !!onSelectAll;
    return (
        <details className="collapse collapse-arrow bg-base-100">
            <summary className="collapse-title font-medium">
                {title} <span className="badge badge-ghost ml-2">{count}</span>
            </summary>
            <div className="collapse-content">
                <p className="text-xs text-base-content/60 mb-2">{hint}</p>
                {action && <div className="mb-2">{action}</div>}
                {onSelectAll && onSelectNone && (
                    <div className="flex items-center gap-2 mb-2 text-xs">
                        <span>{t('discogsApply.selected', { selected, count })}</span>
                        <button type="button" className="btn btn-ghost btn-xs" onClick={onSelectAll}>{t('discogsApply.selectAll')}</button>
                        <button type="button" className="btn btn-ghost btn-xs" onClick={onSelectNone}>{t('discogsApply.selectNone')}</button>
                    </div>
                )}
                <ul className="divide-y divide-base-300 max-h-80 overflow-y-auto">
                    {showAll ? children : children.slice(0, MAX_ROWS)}
                </ul>
                {count > MAX_ROWS && !showAll && (
                    <p className="text-xs text-base-content/50 mt-2">
                        {t(tickable ? 'discogsApply.moreHidden' : 'discogsCheck.moreRows', { count: count - MAX_ROWS })}
                        {(tickable || revealable) && (
                            <button type="button" className="btn btn-ghost btn-xs ml-1" onClick={() => setShowAll(true)}>
                                {t('discogsApply.showAll')}
                            </button>
                        )}
                    </p>
                )}
            </div>
        </details>
    );
};

type Confirm = 'all' | 'selected' | 'dates' | null;

/** About how long Discogs' rate limit makes one added record take (two calls, a bit over a second apart each). */
const SECONDS_PER_RECORD = 5;
/** From this many records to add, the user is told it will take a while before it starts. */
const LARGE_APPLY = 100;
/** Pause between two records in "Refresh all", to stay under Discogs' rate limit (a refresh is a call plus a cover download). */
const REFRESH_ALL_GAP_MS = 1100;

/**
 * What the user changed from the default ticks, for the result identified by `result` (its finish time).
 * New records start ticked, except the opt-in ones, added only when ticked by hand: the new release of a
 * possible move (it may be a record the user already has), and a release a merged record is still on
 * (it can't be added until that record moves). Merged ones start unticked: a merge can combine different editions, so each
 * is applied only when the user chose it.
 */
interface Ticks {
    result: string | null;
    untickedNew: Set<number>;
    tickedOptIn: Set<number>;
    tickedMerged: Set<string>;
    /** Wantlist rows: new wants start ticked, removals start unticked (they delete a want). */
    untickedWantNew: Set<number>;
    tickedWantRemove: Set<number>;
}

/**
 * Check the Discogs collection against Musivault and apply what the user ticks: a button, progress,
 * the last report with tickable rows, and the apply buttons. No record changes until the user applies (a check
 * only saves the hidden link between a record and its Discogs entry).
 */
const DiscogsCheckReport: React.FC = () => {
    const { t } = useTranslation();
    const { refreshCollection } = useCollectionData();
    const { refresh: refreshPending } = useDiscogsPending();
    const [report, setReport] = useState<DiscogsSyncReport | null>(null);
    const [isStarting, setIsStarting] = useState(false);
    const [ticks, setTicksState] = useState<Ticks>({ result: null, untickedNew: new Set(), tickedOptIn: new Set(), tickedMerged: new Set(), untickedWantNew: new Set(), tickedWantRemove: new Set() });
    const [confirm, setConfirm] = useState<Confirm>(null);
    // One refresh at a time: each one calls Discogs.
    const [refreshingId, setRefreshingId] = useState<string | null>(null);
    // Set while "Refresh all" works through the list.
    const [refreshAllProgress, setRefreshAllProgress] = useState<{ done: number; total: number } | null>(null);
    const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const wasApplying = useRef(false);
    const wasChecking = useRef(false);

    const checking = report?.status === 'queued' || report?.status === 'running';
    const applying = report?.apply?.status === 'queued' || report?.apply?.status === 'running';
    const busy = isStarting || checking || applying;

    const load = useCallback(async () => {
        try {
            setReport(await getDiscogsReport());
        } catch (error) {
            console.error('Failed to fetch the Discogs report:', error);
        }
    }, []);

    useEffect(() => {
        void load();
    }, [load]);

    // Poll while a check or an apply runs; both keep going on the server if the user leaves Settings.
    useEffect(() => {
        if (!checking && !applying) return;
        timerRef.current = setTimeout(() => void load(), POLL_MS);
        return () => {
            if (timerRef.current) clearTimeout(timerRef.current);
        };
    }, [checking, applying, report, load]);

    // When a check or an apply finishes: an apply changed the collection under the list, and both change
    // what the navbar badge counts (what the last check left to do).
    useEffect(() => {
        const applyDone = wasApplying.current && !applying;
        const checkDone = wasChecking.current && !checking;
        if (applyDone) void refreshCollection({ silent: true });
        if (applyDone || checkDone) void refreshPending();
        wasApplying.current = applying;
        wasChecking.current = checking;
    }, [applying, checking, refreshCollection, refreshPending]);

    const resultKey = report?.status === 'completed' ? report.finishedAt ?? report.startedAt : null;
    const current: Ticks = ticks.result === resultKey
        ? ticks
        : { result: resultKey, untickedNew: new Set(), tickedOptIn: new Set(), tickedMerged: new Set(), untickedWantNew: new Set(), tickedWantRemove: new Set() };
    const flags = report?.flags ?? [];
    const possibleMoves = new Set(flags.filter(f => f.kind === 'possibleMove').map(f => f.release.releaseId));
    const selectedMerged = new Set((report?.merged ?? []).map(m => m.item.itemId).filter(id => current.tickedMerged.has(id)));
    // The releases merged records are still on: adding one is skipped as "already in your collection" until
    // those records move, which happens first in the same apply.
    const heldReleases = new Set((report?.merged ?? []).map(m => m.item.discogsId));
    const awaitsMerge = (releaseId: number) =>
        (report?.merged ?? []).some(m => m.item.discogsId === releaseId && !selectedMerged.has(m.item.itemId));
    const isOptIn = (releaseId: number) => possibleMoves.has(releaseId) || heldReleases.has(releaseId);
    const selectedNew = new Set((report?.newOnDiscogs ?? []).map(r => r.releaseId).filter(
        id => isOptIn(id) ? current.tickedOptIn.has(id) && !awaitsMerge(id) : !current.untickedNew.has(id)
    ));
    const wantlist = report?.wantlist;
    const selectedWantNew = new Set((wantlist?.newOnDiscogs ?? []).map(w => w.releaseId).filter(id => !current.untickedWantNew.has(id)));
    const selectedWantRemove = new Set((wantlist?.noLongerOnDiscogs ?? []).map(w => w.releaseId).filter(id => current.tickedWantRemove.has(id)));
    const setTicks = (change: Partial<Omit<Ticks, 'result'>>) => setTicksState({ ...current, ...change });

    const start = async () => {
        setIsStarting(true);
        try {
            await startDiscogsCheck();
            await load();
        } catch {
            toastService.error(t('discogsCheck.startFailed'));
        } finally {
            setIsStarting(false);
        }
    };

    const apply = async (selection: DiscogsApplySelection) => {
        setConfirm(null);
        setIsStarting(true);
        try {
            await applyDiscogsSelection(selection);
            await load();
        } catch (error) {
            const busyElsewhere = axios.isAxiosError(error) && error.response?.status === 409;
            toastService.error(t(busyElsewhere ? 'discogsApply.busy' : 'discogsApply.startFailed'));
        } finally {
            setIsStarting(false);
        }
    };

    const stop = async () => {
        try {
            await stopDiscogsApply();
            await load();
        } catch {
            toastService.error(t('discogsApply.stopFailed'));
        }
    };

    /** Same as "Refresh from Discogs" on the record's page; the server then drops the row from the report. */
    const refreshRecord = async ({ item, locallyModified }: DiscogsReportUpdated) => {
        if (locallyModified && !window.confirm(t('album.confirmDiscardLocalEdits'))) return;
        setRefreshingId(item.itemId);
        try {
            await refreshItemFromDiscogs(item.itemId);
            toastService.success(t('album.refreshed'));
            void refreshCollection({ silent: true });
            await load();
        } catch (error) {
            console.error('Failed to refresh from Discogs:', error);
            toastService.error(t('album.failedRefresh'));
        } finally {
            setRefreshingId(null);
        }
    };

    /**
     * Refresh every listed record, one at a time (each calls Discogs, so they are spaced out), then reload the report once.
     * Records with local edits are refreshed only if the user agrees once up front. A failure stops the run: it is most
     * likely Discogs' rate limit, and the records left stay in the report to try again.
     */
    const refreshAll = async (rows: DiscogsReportUpdated[]) => {
        const withEdits = rows.filter(row => row.locallyModified).length;
        const includeEdited = withEdits > 0 && window.confirm(t('discogsCheck.refreshAllLocalEdits', { count: withEdits }));
        const queue = rows.filter(row => includeEdited || !row.locallyModified);
        let done = 0;
        setRefreshAllProgress({ done, total: queue.length });
        try {
            for (const row of queue) {
                if (done > 0) await new Promise(resolve => setTimeout(resolve, REFRESH_ALL_GAP_MS));
                setRefreshingId(row.item.itemId);
                await refreshItemFromDiscogs(row.item.itemId);
                done += 1;
                setRefreshAllProgress({ done, total: queue.length });
            }
            toastService.success(t('discogsCheck.refreshAllDone', { count: done }));
        } catch (error) {
            console.error('Failed to refresh from Discogs:', error);
            toastService.error(t('discogsCheck.refreshAllStopped', { done, total: queue.length }));
        } finally {
            setRefreshingId(null);
            setRefreshAllProgress(null);
            void refreshCollection({ silent: true });
            await load();
        }
    };

    const completed = report?.status === 'completed' ? report : null;
    const updated = completed?.updated ?? [];

    // "Apply all" adds every new record, ticked or not, except the opt-in ones, and relinks nothing: merges are opt-in.
    const selectionOf = (all: boolean): DiscogsApplySelection => ({
        add: completed
            ? completed.newOnDiscogs
                .filter(r => all ? !isOptIn(r.releaseId) : selectedNew.has(r.releaseId))
                .map(r => r.releaseId)
            : [],
        relink: completed && !all
            ? completed.merged
                .filter(m => selectedMerged.has(m.item.itemId))
                .map(m => ({ itemId: m.item.itemId, releaseId: m.release.releaseId }))
            : [],
        // "Apply all" copies every new want but removes none: removals are opt-in, like merges.
        wantAdd: completed
            ? completed.wantlist?.newOnDiscogs.filter(w => all || selectedWantNew.has(w.releaseId)).map(w => w.releaseId) ?? []
            : [],
        wantRemove: completed && !all ? [...selectedWantRemove] : [],
        useDiscogsDates: false
    });
    const estimate = (records: number): string => {
        const totalMinutes = Math.max(1, Math.round((records * SECONDS_PER_RECORD) / 60));
        const hours = Math.floor(totalMinutes / 60);
        const minutes = totalMinutes % 60;
        if (hours === 0) return t('discogsApply.durationMinutes', { minutes });
        return minutes === 0
            ? t('discogsApply.durationHours', { hours })
            : t('discogsApply.durationHoursMinutes', { hours, minutes });
    };
    const tickedCount = selectedNew.size + selectedMerged.size + selectedWantNew.size + selectedWantRemove.size;
    // Only added records take a while (about two Discogs calls each); a want is copied from the list already read.
    const allCount = selectionOf(true).add.length;
    const allWantCount = selectionOf(true).wantAdd.length;
    const applicableCount = completed
        ? completed.counts.newOnDiscogs + completed.counts.merged + (wantlist?.newCount ?? 0) + (wantlist?.removedCount ?? 0)
        : 0;

    const toggle = <K extends number | string>(keys: Set<K>, key: K): Set<K> => {
        const next = new Set(keys);
        if (!next.delete(key)) next.add(key);
        return next;
    };

    return (
        <div className="mt-4 pt-4 border-t border-base-300 flex flex-col gap-3">
            <div>
                <h3 className="font-semibold">{t('discogsCheck.title')}</h3>
                <p className="text-sm text-base-content/70">{t('discogsCheck.description')}</p>
            </div>

            <button className="btn btn-primary btn-sm self-start" disabled={busy} onClick={start}>
                {(isStarting || checking) && <span className="loading loading-spinner loading-xs"></span>}
                {t('discogsCheck.checkNow')}
            </button>

            {report?.status === 'queued' && (
                <p className="text-sm text-base-content/70">{t('discogsCheck.queued')}</p>
            )}
            {report?.status === 'running' && (
                <p className="text-sm text-base-content/70">
                    {report.progress.pages > 0
                        ? t('discogsCheck.progress', { page: report.progress.page, pages: report.progress.pages })
                        : t('discogsCheck.starting')}
                </p>
            )}
            {report?.status === 'error' && (
                <div role="alert" className="alert alert-warning text-sm">
                    <span>{t(report.errorCode === 'needsReconnect' ? 'discogsAccount.needsReconnect' : 'discogsCheck.failed')}</span>
                </div>
            )}

            {report?.apply && <DiscogsApplyStatus apply={report.apply} onStop={() => void stop()} />}

            {completed && (
                <div className="flex flex-col gap-2">
                    <p className="text-xs text-base-content/50">
                        {t('discogsCheck.lastChecked', { date: new Date(completed.finishedAt ?? completed.startedAt).toLocaleString() })}
                    </p>
                    <p className="text-sm">
                        {t('discogsCheck.summary', { discogs: completed.counts.discogs, matched: completed.counts.matched })}
                    </p>
                    {completed.counts.dateDiffers > 0 && (
                        <div className="flex flex-wrap items-center gap-2">
                            <p className="text-sm text-base-content/70">
                                {t('discogsCheck.dateDiffers', { count: completed.counts.dateDiffers })}
                            </p>
                            <button className="btn btn-outline btn-xs" disabled={busy} onClick={() => setConfirm('dates')}>
                                {t('discogsApply.useDates')}
                            </button>
                        </div>
                    )}
                    {completed.counts.newOnDiscogs + completed.counts.merged + completed.counts.onlyInMusivault + updated.length
                        + (wantlist?.newCount ?? 0) + (wantlist?.removedCount ?? 0) === 0 && (
                        <p className="text-sm text-success">{t('discogsCheck.inSync')}</p>
                    )}

                    {wantlist && (
                        <p className="text-sm" data-testid="wantlist-summary">
                            {wantlist.status === 'failed'
                                ? t('discogsCheck.wantlistFailed')
                                : t('discogsCheck.wantlistSummary', { total: wantlist.total, local: wantlist.localOnly })}
                        </p>
                    )}

                    {applicableCount > 0 && (
                        <div className="flex flex-wrap gap-2">
                            <button
                                className="btn btn-primary btn-sm"
                                disabled={busy || tickedCount === 0}
                                onClick={() => selectedNew.size > LARGE_APPLY ? setConfirm('selected') : void apply(selectionOf(false))}
                            >
                                {t('discogsApply.applySelected', { count: tickedCount })}
                            </button>
                            {allCount + allWantCount > 0 && (
                                <button
                                    className="btn btn-outline btn-sm"
                                    disabled={busy}
                                    onClick={() => allCount > 0 ? setConfirm('all') : void apply(selectionOf(true))}
                                >
                                    {t('discogsApply.applyAll', { count: allCount + allWantCount })}
                                </button>
                            )}
                        </div>
                    )}

                    <Section title={t('discogsCheck.flagsTitle')} hint={t('discogsCheck.flagsHint')} count={flags.length}>
                        {flags.map(flag => <FlagRow key={flag.item.itemId} flag={flag} />)}
                    </Section>
                    <Section
                        title={t('discogsCheck.newTitle')}
                        hint={t('discogsCheck.newHint')}
                        count={completed.counts.newOnDiscogs}
                        selected={selectedNew.size}
                        onSelectAll={() => setTicks({ untickedNew: new Set() })}
                        onSelectNone={() => setTicks({
                            untickedNew: new Set(completed.newOnDiscogs.map(r => r.releaseId)),
                            tickedOptIn: new Set()
                        })}
                    >
                        {completed.newOnDiscogs.map(r => (
                            <Row
                                key={r.releaseId}
                                artist={r.artist}
                                title={r.title}
                                detail={[
                                    r.year,
                                    r.format,
                                    possibleMoves.has(r.releaseId) && t('discogsCheck.newPossibleMove'),
                                    awaitsMerge(r.releaseId) && t('discogsCheck.newNeedsMerge')
                                ].filter(Boolean).join(' · ')}
                                discogsId={r.releaseId}
                                checked={selectedNew.has(r.releaseId)}
                                disabled={awaitsMerge(r.releaseId)}
                                onToggle={() => setTicks(isOptIn(r.releaseId)
                                    ? { tickedOptIn: toggle(current.tickedOptIn, r.releaseId) }
                                    : { untickedNew: toggle(current.untickedNew, r.releaseId) })}
                            />
                        ))}
                    </Section>
                    <Section
                        title={t('discogsCheck.mergedTitle')}
                        hint={t('discogsCheck.mergedHint')}
                        count={completed.counts.merged}
                        selected={selectedMerged.size}
                        onSelectAll={() => setTicks({ tickedMerged: new Set(completed.merged.map(m => m.item.itemId)) })}
                        onSelectNone={() => setTicks({ tickedMerged: new Set() })}
                    >
                        {completed.merged.map(m => (
                            <Row
                                key={m.item.itemId}
                                artist={m.item.artist}
                                title={m.item.title}
                                detail={[
                                    t('discogsCheck.mergedDetail', { id: m.release.releaseId }),
                                    t(m.match === 'instance' ? 'discogsCheck.mergedExact' : 'discogsCheck.mergedLikely')
                                ].join(' · ')}
                                discogsId={m.release.releaseId}
                                checked={selectedMerged.has(m.item.itemId)}
                                onToggle={() => setTicks({ tickedMerged: toggle(current.tickedMerged, m.item.itemId) })}
                            />
                        ))}
                    </Section>
                    <Section
                        title={t('discogsCheck.wantNewTitle')}
                        hint={t('discogsCheck.wantNewHint')}
                        count={wantlist?.newCount ?? 0}
                        selected={selectedWantNew.size}
                        onSelectAll={() => setTicks({ untickedWantNew: new Set() })}
                        onSelectNone={() => setTicks({ untickedWantNew: new Set((wantlist?.newOnDiscogs ?? []).map(w => w.releaseId)) })}
                    >
                        {(wantlist?.newOnDiscogs ?? []).map(w => (
                            <Row
                                key={w.releaseId}
                                artist={w.artist}
                                title={w.title}
                                detail={[w.year, w.format].filter(Boolean).join(' · ')}
                                discogsId={w.releaseId}
                                checked={selectedWantNew.has(w.releaseId)}
                                onToggle={() => setTicks({ untickedWantNew: toggle(current.untickedWantNew, w.releaseId) })}
                            />
                        ))}
                    </Section>
                    <Section
                        title={t('discogsCheck.wantGoneTitle')}
                        hint={t('discogsCheck.wantGoneHint')}
                        count={wantlist?.removedCount ?? 0}
                        selected={selectedWantRemove.size}
                        onSelectAll={() => setTicks({ tickedWantRemove: new Set((wantlist?.noLongerOnDiscogs ?? []).map(w => w.releaseId)) })}
                        onSelectNone={() => setTicks({ tickedWantRemove: new Set() })}
                    >
                        {(wantlist?.noLongerOnDiscogs ?? []).map(w => (
                            <Row
                                key={w.releaseId}
                                artist={w.artist}
                                title={w.title}
                                detail={[w.year, w.format].filter(Boolean).join(' · ')}
                                discogsId={w.releaseId}
                                checked={selectedWantRemove.has(w.releaseId)}
                                onToggle={() => setTicks({ tickedWantRemove: toggle(current.tickedWantRemove, w.releaseId) })}
                            />
                        ))}
                    </Section>
                    <Section
                        title={t('discogsCheck.updatedTitle')}
                        hint={t('discogsCheck.updatedHint')}
                        count={updated.length}
                        revealable
                        action={
                            <button
                                type="button"
                                className="btn btn-outline btn-sm"
                                disabled={busy || refreshingId !== null}
                                onClick={() => void refreshAll(updated)}
                            >
                                {refreshAllProgress && <span className="loading loading-spinner loading-xs"></span>}
                                {refreshAllProgress
                                    ? t('discogsCheck.refreshAllProgress', refreshAllProgress)
                                    : t('discogsCheck.refreshAll', { count: updated.length })}
                            </button>
                        }
                    >
                        {updated.map(u => (
                            <Row
                                key={u.item.itemId}
                                artist={u.item.artist}
                                title={u.item.title}
                                detail={[
                                    u.item.format,
                                    t('discogsCheck.updatedFields', {
                                        fields: u.fields.map(field => t(UPDATED_FIELD_TEXT[field])).join(', ')
                                    }),
                                    u.locallyModified && t('discogsCheck.updatedLocalEdits')
                                ].filter(Boolean).join(' · ')}
                                discogsId={u.item.discogsId}
                                action={
                                    <button
                                        type="button"
                                        className="btn btn-outline btn-xs"
                                        disabled={busy || refreshingId !== null}
                                        onClick={() => void refreshRecord(u)}
                                        aria-label={`${t('discogsCheck.refresh')}: ${u.item.artist} — ${u.item.title}`}
                                    >
                                        {refreshingId === u.item.itemId && <span className="loading loading-spinner loading-xs"></span>}
                                        {t('discogsCheck.refresh')}
                                    </button>
                                }
                            />
                        ))}
                    </Section>
                    <Section
                        title={t('discogsCheck.onlyTitle')}
                        hint={t('discogsCheck.onlyHint')}
                        count={completed.counts.onlyInMusivault}
                    >
                        {completed.onlyInMusivault.map(i => (
                            <Row key={i.itemId} artist={i.artist} title={i.title} detail={i.format} discogsId={i.discogsId} />
                        ))}
                    </Section>
                </div>
            )}

            {confirm && completed && (
                <dialog className="modal modal-middle px-2 sm:px-4" open onCancel={() => setConfirm(null)}>
                    <div className="modal-box">
                        <h3 className="font-bold text-lg">
                            {t(
                                confirm === 'all' ? 'discogsApply.confirmAllTitle'
                                    : confirm === 'selected' ? 'discogsApply.confirmLargeTitle'
                                        : 'discogsApply.confirmDatesTitle'
                            )}
                        </h3>
                        <p className="py-3 text-sm">
                            {confirm === 'dates'
                                ? t('discogsApply.confirmDatesBody', { count: completed.counts.dateDiffers })
                                : confirm === 'all'
                                    ? t('discogsApply.confirmAllBody', { added: allCount })
                                    : t('discogsApply.confirmLargeBody', { count: selectedNew.size })}
                        </p>
                        {confirm !== 'dates' && (confirm === 'selected' || allCount > LARGE_APPLY) && (
                            <p className="text-sm text-warning">
                                {t('discogsApply.longWarning', {
                                    count: confirm === 'selected' ? selectedNew.size : allCount,
                                    duration: estimate(confirm === 'selected' ? selectedNew.size : allCount)
                                })}
                            </p>
                        )}
                        <div className="modal-action">
                            <button className="btn btn-ghost" onClick={() => setConfirm(null)}>{t('discogsApply.cancel')}</button>
                            <button
                                className="btn btn-primary"
                                onClick={() => void apply(confirm === 'dates' ? { add: [], relink: [], wantAdd: [], wantRemove: [], useDiscogsDates: true } : selectionOf(confirm === 'all'))}
                            >
                                {t('discogsApply.confirm')}
                            </button>
                        </div>
                    </div>
                    <form method="dialog" className="modal-backdrop">
                        <button type="button" onClick={() => setConfirm(null)}>{t('discogsApply.cancel')}</button>
                    </form>
                </dialog>
            )}
        </div>
    );
};

export default DiscogsCheckReport;
