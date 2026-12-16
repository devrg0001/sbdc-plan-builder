import { fetchCached, parseCsv, SourceUnavailable } from "./http";
import { countyKey, type stateOf } from "./geo";

/**
 * BLS Quarterly Census of Employment and Wages (QCEW) open data: annual averages by county and
 * industry. No key needed. Falls back from the 6-digit NAICS code to broader codes when a county
 * figure is suppressed for confidentiality.
 */
const API = "https://data.bls.gov/cew/data/api";
const TITLES = "https://data.bls.gov/cew/doc/titles/area/area_titles.csv";

export async function countyFips(state: NonNullable<ReturnType<typeof stateOf>>, county: string) {
  const rows = parseCsv((await fetchCached(TITLES, { ttlDays: 180 })).toString("utf8"));
  const want = countyKey(county);
  const hit = rows.find((r) => r.area_fips.startsWith(state.fips) && !r.area_fips.endsWith("000") && r.area_title.endsWith(state.name) && countyKey(r.area_title.replace(`, ${state.name}`, "")) === want);
  return hit ? { fips: hit.area_fips, title: hit.area_title } : null;
}

export interface QcewFigures {
  year: number;
  areaTitle: string;
  industryCode: string;
  establishments: number;
  employment: number;
  avgAnnualPay: number;
  employmentChangePct: number | null;
  url: string;
}

export async function qcewCounty(areaFips: string, areaTitle: string, naics: string): Promise<{ industry: QcewFigures | null; allPrivate: QcewFigures | null }> {
  const thisYear = new Date().getFullYear();
  for (const year of [thisYear - 1, thisYear - 2, thisYear - 3]) {
    const url = `${API}/${year}/a/area/${areaFips}.csv`;
    let rows: Record<string, string>[];
    try {
      rows = parseCsv((await fetchCached(url, { ttlDays: 30 })).toString("utf8"));
    } catch (e) {
      if (e instanceof SourceUnavailable) continue;
      throw e;
    }
    if (!rows.length) continue;
    const pick = (code: string): QcewFigures | null => {
      const r = rows.find((x) => x.own_code === "5" && x.industry_code === code && x.size_code === "0" && x.disclosure_code !== "N" && Number(x.annual_avg_estabs) > 0);
      if (!r) return null;
      return {
        year,
        areaTitle,
        industryCode: code,
        establishments: Number(r.annual_avg_estabs),
        employment: Number(r.annual_avg_emplvl),
        avgAnnualPay: Number(r.avg_annual_pay),
        employmentChangePct: r.oty_annual_avg_emplvl_pct_chg ? Number(r.oty_annual_avg_emplvl_pct_chg) : null,
        url: `https://data.bls.gov/cew/apps/table_maker/v4/table_maker.htm#type=1&year=${year}&qtr=A&own=5&ind=${code}&supp=0`,
      };
    };
    let industry: QcewFigures | null = null;
    for (const len of [6, 5, 4, 3]) {
      if (naics.length < len) continue;
      industry = pick(naics.slice(0, len));
      if (industry) break;
    }
    return { industry, allPrivate: pick("10") };
  }
  throw new SourceUnavailable("BLS QCEW data isn't available for that county right now.");
}
