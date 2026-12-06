import { baselineLabel, DEFAULT_CLIMATE_BASELINE, fetchArchiveDaily } from "./archive.js";
import type { ClimateBaseline, ClimateNormal, Location } from "./types.js";

/** WMO-standard climate baseline period used for computing normals. */
export const CLIMATE_BASELINE_START_YEAR = DEFAULT_CLIMATE_BASELINE.startYear;
export const CLIMATE_BASELINE_END_YEAR = DEFAULT_CLIMATE_BASELINE.endYear;

/** Human-readable label for the baseline period, used in rendering. */
export const CLIMATE_BASELINE_LABEL = baselineLabel(DEFAULT_CLIMATE_BASELINE);

const CLIMATE_VARIABLES = ["temperature_2m_max", "temperature_2m_min", "precipitation_sum"] as const;

/** Arithmetic mean of a non-empty number array. */
function mean(values: number[]): number
{
    return values.reduce((a, b) => a + b, 0) / values.length;
}

/**
 * Fetch per-day long-term climate normals for the given forecast dates from the
 * Open-Meteo archive (ERA5 reanalysis). The normal for a calendar date is the
 * mean of that date's daily max/min/precipitation over `baseline` (default 1991–2020).
 *
 * Implementation note: a single contiguous request spanning the baseline range
 * for the forecast's calendar window is used (rather than many per-year
 * requests) to stay under the no-key API's rate limit. The response covers
 * every day in the range; we filter client-side by calendar date (MM-DD).
 * Returns an empty array if the request fails — the outlook degrades gracefully.
 */
export async function fetchClimateNormals(
    loc: Location,
    forecastDates: string[],
    baseline: ClimateBaseline = DEFAULT_CLIMATE_BASELINE,
): Promise<ClimateNormal[]>
{
    if (forecastDates.length === 0)
    {
        return [];
    }
    const first = forecastDates[0];
    const last = forecastDates[forecastDates.length - 1];
    if (!first || !last)
    {
        return [];
    }
    const firstMmdd = first.slice(5);
    const lastMmdd = last.slice(5);
    const startDate = `${baseline.startYear}-${firstMmdd}`;
    const endDate = `${baseline.endYear}-${lastMmdd}`;
    const daily = await fetchArchiveDaily(loc, startDate, endDate, CLIMATE_VARIABLES, { timeoutMs: 20_000 });
    if (!daily)
    {
        // Network/timeout/parse failure — degrade gracefully (no climate context).
        return [];
    }
    // Group baseline values by calendar date (MM-DD) and average.
    const groups = new Map<string, { max: number[]; min: number[]; precip: number[] }>();
    for (let i = 0; i < daily.time.length; i++)
    {
        const time = daily.time[i];
        if (!time)
        {
            continue;
        }
        const mmdd = time.slice(5);
        const g = groups.get(mmdd) ?? { max: [], min: [], precip: [] };
        const mx = daily.temperature_2m_max?.[i];
        const mn = daily.temperature_2m_min?.[i];
        const pr = daily.precipitation_sum?.[i];
        if (mx !== undefined && mx !== null)
        {
            g.max.push(mx);
        }
        if (mn !== undefined && mn !== null)
        {
            g.min.push(mn);
        }
        if (pr !== undefined && pr !== null)
        {
            g.precip.push(pr);
        }
        groups.set(mmdd, g);
    }
    return forecastDates.map((date) =>
    {
        const g = groups.get(date.slice(5));
        return {
            date,
            normalMax: g && g.max.length > 0 ? mean(g.max) : null,
            normalMin: g && g.min.length > 0 ? mean(g.min) : null,
            normalPrecip: g && g.precip.length > 0 ? mean(g.precip) : null,
        };
    });
}
