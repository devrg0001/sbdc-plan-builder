import { fetchCached, SourceUnavailable } from "./http";
import { countyKey, type stateOf } from "./geo";

/**
 * Census Bureau API: ACS 5-year demographics (place and county) and County Business Patterns.
 * The API requires a free key (CENSUS_API_KEY); without one these lookups report that they are
 * unavailable and the advisor falls back to cited web research.
 */
const BASE = "https://api.census.gov/data";

export function censusConfigured() {
  return !!process.env.CENSUS_API_KEY;
}

async function query(path: string, params: Record<string, string>) {
  const key = process.env.CENSUS_API_KEY;
  if (!key) throw new SourceUnavailable("Census data needs a free API key (CENSUS_API_KEY).");
  const qs = new URLSearchParams({ ...params, key }).toString();
  const buf = await fetchCached(`${BASE}/${path}?${qs}`, { ttlDays: 60 });
  const rows = JSON.parse(buf.toString("utf8")) as string[][];
  const [head, ...body] = rows;
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]])));
}

/** Public URL of a query, without the key, for the citation. */
function citeUrl(path: string, params: Record<string, string>) {
  return `${BASE}/${path}?${new URLSearchParams(params).toString()}`;
}

const ACS_VARS = {
  B01003_001E: "population",
  B19013_001E: "median_household_income",
  B01002_001E: "median_age",
  B11001_001E: "households",
  B15003_001E: "edu_total",
  B15003_022E: "edu_bachelors",
  B15003_023E: "edu_masters",
  B15003_024E: "edu_professional",
  B15003_025E: "edu_doctorate",
} as const;

export interface Demographics {
  name: string;
  year: number;
  population: number;
  medianHouseholdIncome: number | null;
  medianAge: number | null;
  households: number;
  bachelorsOrHigherPct: number | null;
  url: string;
}

function toDemographics(r: Record<string, string>, year: number, url: string): Demographics {
  const n = (k: string) => (r[k] && Number(r[k]) >= 0 ? Number(r[k]) : null);
  const edu = n("B15003_001E");
  const ba = ["B15003_022E", "B15003_023E", "B15003_024E", "B15003_025E"].reduce((s, k) => s + (n(k) ?? 0), 0);
  return { name: r.NAME, year, population: n("B01003_001E") ?? 0, medianHouseholdIncome: n("B19013_001E"), medianAge: n("B01002_001E"), households: n("B11001_001E") ?? 0, bachelorsOrHigherPct: edu ? Math.round((ba / edu) * 1000) / 10 : null, url };
}

async function acsYears<T>(fn: (year: number) => Promise<T>): Promise<T> {
  const y = new Date().getFullYear();
  let last: unknown;
  for (const year of [y - 1, y - 2, y - 3]) {
    try {
      return await fn(year);
    } catch (e) {
      last = e;
      if (e instanceof SourceUnavailable && /key/.test(e.message)) throw e;
    }
  }
  throw last instanceof Error ? last : new SourceUnavailable("Census data isn't available right now.");
}

export async function placeDemographics(state: NonNullable<ReturnType<typeof stateOf>>, city: string): Promise<Demographics | null> {
  return acsYears(async (year) => {
    const params = { get: ["NAME", ...Object.keys(ACS_VARS)].join(","), for: "place:*", in: `state:${state.fips}` };
    const rows = await query(`${year}/acs/acs5`, params);
    const want = city.toLowerCase().trim();
    const hit = rows.find((r) => r.NAME.toLowerCase().replace(/ (city|town|borough|village|cdp|municipality)?,.*$/, "") === want);
    return hit ? toDemographics(hit, year, citeUrl(`${year}/acs/acs5`, { ...params, for: `place:${hit.place}` })) : null;
  });
}

export async function countyDemographics(state: NonNullable<ReturnType<typeof stateOf>>, county: string): Promise<Demographics | null> {
  return acsYears(async (year) => {
    const params = { get: ["NAME", ...Object.keys(ACS_VARS)].join(","), for: "county:*", in: `state:${state.fips}` };
    const rows = await query(`${year}/acs/acs5`, params);
    const hit = rows.find((r) => countyKey(r.NAME.split(",")[0]) === countyKey(county));
    return hit ? toDemographics(hit, year, citeUrl(`${year}/acs/acs5`, { ...params, for: `county:${hit.county}` })) : null;
  });
}

export async function countyBusinessPatterns(countyFips5: string, naics: string) {
  const y = new Date().getFullYear();
  for (const year of [y - 2, y - 3, y - 4]) {
    for (const naicsVar of ["NAICS2022", "NAICS2017"]) {
      const params = { get: `ESTAB,EMP,PAYANN,${naicsVar}_LABEL`, for: `county:${countyFips5.slice(2)}`, in: `state:${countyFips5.slice(0, 2)}`, [naicsVar]: naics };
      try {
        const [r] = await query(`${year}/cbp`, params);
        if (r) return { year, naics, label: r[`${naicsVar}_LABEL`], establishments: Number(r.ESTAB), employees: Number(r.EMP), url: citeUrl(`${year}/cbp`, params) };
      } catch (e) {
        if (e instanceof SourceUnavailable && /key/.test(e.message)) throw e;
      }
    }
  }
  return null;
}
