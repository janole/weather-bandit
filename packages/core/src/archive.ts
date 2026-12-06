import type { ClimateBaseline, Location } from "./types.js";

export type { ClimateBaseline };

/**
 * Shared client for the Open-Meteo archive (ERA5 reanalysis). Every caller
 * that reads historical data (climate normals, analog years, history, compare)
 * goes through here, so the URL, response shape and failure behaviour live in
 * one place. Fetches never throw: any failure comes back as `null` and the
 * caller renders a note instead of data.
 */

/** Open-Meteo archive (ERA5 reanalysis) base URL for historical data. */
export const ARCHIVE_BASE = "https://archive-api.open-meteo.com";

/** Default request timeout for archive calls. */
export const DEFAULT_ARCHIVE_TIMEOUT_MS = 30_000;

/** First day ERA5 covers. */
export const ERA5_FIRST_DATE = "1940-01-01";

/** ERA5 trails real time by roughly this many days. */
export const ERA5_LATENCY_DAYS = 5;

/** WMO-standard climate normal period. */
export const DEFAULT_CLIMATE_BASELINE: Readonly<ClimateBaseline> = Object.freeze({ startYear: 1991, endYear: 2020 });

/** Human-readable label for a baseline, e.g. `1991–2020`. */
export function baselineLabel(baseline: ClimateBaseline): string
{
    return `${baseline.startYear}–${baseline.endYear}`;
}

/**
 * Columnar archive series: `time` plus one array per requested variable.
 * A variable the API omitted is `undefined`; individual missing values are `null`.
 */
export type ArchiveSeries<V extends string> = { time: string[] } & Partial<Record<V, (number | null)[]>>;

/** Options shared by the archive fetchers. */
export interface ArchiveFetchOptions
{
    /** Request timeout in milliseconds (default 30 s). */
    timeoutMs?: number;
}

type Resolution = "daily" | "hourly";

async function fetchArchive<V extends string>(
    resolution: Resolution,
    loc: Location,
    start: string,
    end: string,
    variables: readonly V[],
    options: ArchiveFetchOptions,
): Promise<ArchiveSeries<V> | null>
{
    // timezone=auto keeps day boundaries and hours in the location's local time.
    const url =
        `${ARCHIVE_BASE}/v1/archive?latitude=${loc.latitude}&longitude=${loc.longitude}`
        + `&start_date=${start}&end_date=${end}`
        + `&${resolution}=${variables.join(",")}&timezone=auto`;
    try
    {
        const res = await fetch(url, { signal: AbortSignal.timeout(options.timeoutMs ?? DEFAULT_ARCHIVE_TIMEOUT_MS) });
        if (!res.ok)
        {
            return null;
        }
        const data = (await res.json()) as Partial<Record<Resolution, ArchiveSeries<V>>>;
        const series = data[resolution];
        if (!series || !Array.isArray(series.time) || series.time.length === 0)
        {
            return null;
        }
        return series;
    }
    catch
    {
        // Network, timeout or parse failure.
        return null;
    }
}

/**
 * Fetch daily archive values for `start`..`end` (ISO dates, inclusive) in one
 * request. Returns `null` on any failure or an empty response.
 */
export function fetchArchiveDaily<V extends string>(
    loc: Location,
    start: string,
    end: string,
    variables: readonly V[],
    options: ArchiveFetchOptions = {},
): Promise<ArchiveSeries<V> | null>
{
    return fetchArchive("daily", loc, start, end, variables, options);
}

/**
 * Fetch hourly archive values for `start`..`end` (ISO dates, inclusive) in one
 * request. Returns `null` on any failure or an empty response.
 */
export function fetchArchiveHourly<V extends string>(
    loc: Location,
    start: string,
    end: string,
    variables: readonly V[],
    options: ArchiveFetchOptions = {},
): Promise<ArchiveSeries<V> | null>
{
    return fetchArchive("hourly", loc, start, end, variables, options);
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function isValidIsoDate(value: string): boolean
{
    if (!ISO_DATE.test(value))
    {
        return false;
    }
    const d = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/** Latest date ERA5 can be expected to serve, given today's date (UTC). */
export function latestArchiveDate(now: Date = new Date()): string
{
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    d.setUTCDate(d.getUTCDate() - ERA5_LATENCY_DAYS);
    return d.toISOString().slice(0, 10);
}

/**
 * Check that `start`..`end` is a well-formed range ERA5 can serve. Returns a
 * user-facing error message, or `null` when the range is fine. Callers check
 * this before fetching so an out-of-range date gets a clear message instead
 * of an empty table.
 */
export function validateArchiveRange(start: string, end: string = start, now: Date = new Date()): string | null
{
    for (const value of [start, end])
    {
        if (!isValidIsoDate(value))
        {
            return `Invalid date "${value}" — expected YYYY-MM-DD.`;
        }
    }
    if (end < start)
    {
        return `End date ${end} is before start date ${start}.`;
    }
    if (start < ERA5_FIRST_DATE)
    {
        return `The ERA5 archive starts on ${ERA5_FIRST_DATE}; ${start} is too early.`;
    }
    const latest = latestArchiveDate(now);
    if (end > latest)
    {
        return `The ERA5 archive trails real time by about ${ERA5_LATENCY_DAYS} days; the latest available date is ${latest}, ${end} is too recent.`;
    }
    return null;
}
