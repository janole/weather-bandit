import { afterEach, describe, expect, it, vi } from "vitest";

import { baselineLabel, DEFAULT_CLIMATE_BASELINE, fetchArchiveDaily, fetchArchiveHourly, latestArchiveDate, validateArchiveRange } from "../src/archive.js";
import type { Location } from "../src/types.js";

const berlin: Location = { name: "Berlin", latitude: 52.52, longitude: 13.405, country: "Germany" };

function stubFetch(body: unknown, ok = true): ReturnType<typeof vi.fn>
{
    const fn = vi.fn(async () => ({ ok, status: ok ? 200 : 500, json: async () => body }) as Response);
    vi.stubGlobal("fetch", fn);
    return fn;
}

afterEach(() =>
{
    vi.unstubAllGlobals();
});

describe("fetchArchiveDaily", () =>
{
    it("requests the given range and variables in local time and returns the daily block", async () =>
    {
        const daily = { time: ["2019-07-05"], temperature_2m_max: [20.9], precipitation_sum: [1.2] };
        const fn = stubFetch({ daily });
        const out = await fetchArchiveDaily(berlin, "2019-07-05", "2019-07-05", ["temperature_2m_max", "precipitation_sum"]);
        expect(out).toEqual(daily);
        const url = String(fn.mock.calls[0]?.[0]);
        expect(url).toContain("https://archive-api.open-meteo.com/v1/archive?");
        expect(url).toContain("latitude=52.52&longitude=13.405");
        expect(url).toContain("start_date=2019-07-05&end_date=2019-07-05");
        expect(url).toContain("&daily=temperature_2m_max,precipitation_sum");
        expect(url).toContain("timezone=auto");
    });

    it("returns null on an HTTP error", async () =>
    {
        stubFetch({}, false);
        expect(await fetchArchiveDaily(berlin, "2019-07-05", "2019-07-05", ["temperature_2m_max"])).toBeNull();
    });

    it("returns null on an empty response", async () =>
    {
        stubFetch({ daily: { time: [] } });
        expect(await fetchArchiveDaily(berlin, "2019-07-05", "2019-07-05", ["temperature_2m_max"])).toBeNull();
    });

    it("returns null on a network error instead of throwing", async () =>
    {
        vi.stubGlobal("fetch", vi.fn(async () =>
        {
            throw new Error("timeout");
        }));
        expect(await fetchArchiveDaily(berlin, "2019-07-05", "2019-07-05", ["temperature_2m_max"])).toBeNull();
    });
});

describe("fetchArchiveHourly", () =>
{
    it("requests hourly variables and returns the hourly block", async () =>
    {
        const hourly = { time: ["2019-07-05T00:00", "2019-07-05T01:00"], temperature_2m: [16.1, 15.8] };
        const fn = stubFetch({ hourly });
        const out = await fetchArchiveHourly(berlin, "2019-07-05", "2019-07-05", ["temperature_2m"]);
        expect(out).toEqual(hourly);
        expect(String(fn.mock.calls[0]?.[0])).toContain("&hourly=temperature_2m&");
    });

    it("returns null when only a daily block comes back", async () =>
    {
        stubFetch({ daily: { time: ["2019-07-05"] } });
        expect(await fetchArchiveHourly(berlin, "2019-07-05", "2019-07-05", ["temperature_2m"])).toBeNull();
    });
});

describe("baseline", () =>
{
    it("defaults to the WMO 1991–2020 period", () =>
    {
        expect(DEFAULT_CLIMATE_BASELINE).toEqual({ startYear: 1991, endYear: 2020 });
        expect(baselineLabel(DEFAULT_CLIMATE_BASELINE)).toBe("1991–2020");
        expect(baselineLabel({ startYear: 1961, endYear: 1990 })).toBe("1961–1990");
    });
});

describe("validateArchiveRange", () =>
{
    const now = new Date("2026-12-04T12:00:00Z");

    it("accepts a past date and range", () =>
    {
        expect(validateArchiveRange("2019-07-05", undefined, now)).toBeNull();
        expect(validateArchiveRange("1940-01-01", "2026-11-29", now)).toBeNull();
    });

    it("rejects malformed and impossible dates", () =>
    {
        expect(validateArchiveRange("5.7.2019", undefined, now)).toMatch(/expected YYYY-MM-DD/);
        expect(validateArchiveRange("2019-02-30", undefined, now)).toMatch(/Invalid date "2019-02-30"/);
    });

    it("rejects a reversed range", () =>
    {
        expect(validateArchiveRange("2019-07-06", "2019-07-05", now)).toMatch(/before start date/);
    });

    it("rejects dates before ERA5 begins", () =>
    {
        expect(validateArchiveRange("1939-12-31", undefined, now)).toMatch(/starts on 1940-01-01/);
    });

    it("rejects dates inside the ERA5 latency window", () =>
    {
        expect(latestArchiveDate(now)).toBe("2026-11-29");
        expect(validateArchiveRange("2026-11-30", undefined, now)).toMatch(/latest available date is 2026-11-29/);
        expect(validateArchiveRange("2026-11-01", "2026-12-01", now)).toMatch(/too recent/);
    });
});
