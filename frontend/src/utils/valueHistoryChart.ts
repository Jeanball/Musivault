import type { ValueChangePeriod, ValuePoint } from '../api/collection';

/** Any dated value point that can be plotted on a time-scaled chart. */
export interface DatedValuePoint {
    date: string;
    value: number;
}

const PERIOD_DAYS: Record<Exclude<ValueChangePeriod, 'all'>, number> = {
    '30d': 30,
    '90d': 90,
    '1y': 365,
};

function toLocalDayKey(date: Date): string {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

/**
 * Slice a release's points to the selected period, including the latest point
 * on or before the cutoff day so the line reflects the price entering the window.
 */
export function filterPointsByPeriod<T extends DatedValuePoint>(
    points: readonly T[],
    period: ValueChangePeriod,
    now: Date = new Date()
): T[] {
    if (period === 'all' || points.length <= 1) {
        return [...points];
    }

    const cutoff = new Date(now.getTime());
    cutoff.setDate(cutoff.getDate() - PERIOD_DAYS[period]);
    const cutoffDay = toLocalDayKey(cutoff);

    let baselineIndex = -1;
    for (let i = 0; i < points.length; i++) {
        if (points[i].date <= cutoffDay) {
            baselineIndex = i;
        } else {
            break;
        }
    }

    if (baselineIndex >= 0) {
        return points.slice(baselineIndex);
    }
    return [...points];
}

/** A value history point with its day as a timestamp, which is what a time-scaled axis needs. */
export type ChartPoint<T extends DatedValuePoint = ValuePoint> = T & {
    t: number;
};

/**
 * Add a timestamp `t` to each point so the chart spaces them by time, not by position.
 * The history is sparse (a day is stored only when the value changes), so gaps vary.
 * `date` is a `YYYY-MM-DD` day key written by the backend in local time, so it is parsed as a local
 * midnight; a bare `new Date('YYYY-MM-DD')` would be UTC and could land on the previous day.
 */
export function toChartPoints<T extends DatedValuePoint>(points: T[]): ChartPoint<T>[] {
    return points.map(p => ({ ...p, t: new Date(`${p.date}T00:00:00`).getTime() }));
}

/** Short `M/D/YY` axis label for a timestamp. */
export function formatAxisDate(ts: number): string {
    const d = new Date(ts);
    return `${d.getMonth() + 1}/${d.getDate()}/${d.getFullYear().toString().slice(2)}`;
}
