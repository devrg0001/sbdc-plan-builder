import "server-only";
import { prisma } from "@/lib/db";
import { upsertFacts, type FactInput } from "@/lib/plan-service";
import { stateOf } from "./geo";
import { SourceUnavailable } from "./http";
import { sizeStandard, validateNaics } from "./sba";
import { countyFips, qcewCounty } from "./bls";
import { censusConfigured, countyBusinessPatterns, countyDemographics, placeDemographics } from "./census";

/**
 * Local market snapshot from public data: SBA size standard, BLS QCEW county industry figures,
 * Census ACS demographics and County Business Patterns. Every figure is stored as a PROPOSED
 * fact linked to its Citation; the owner confirms before it prints as fact. Nothing personal is
 * sent: only a NAICS code, a state, a county and a city name.
 */

async function cite(planId: string, provider: string, c: { url: string; title: string; publisher: string; snippet?: string }) {
  const existing = await prisma.citation.findFirst({ where: { planId, url: c.url, provider } });
  if (existing) return existing.id;
  return (await prisma.citation.create({ data: { planId, provider, url: c.url, title: c.title, publisher: c.publisher, snippet: c.snippet?.slice(0, 600) } })).id;
}

const s = (n: number) => String(Math.round(n * 10) / 10);

export interface SnapshotResult {
  recorded: string[];
  unavailable: { source: string; reason: string }[];
  needs: string[];
}

const reason = (e: unknown) => (e instanceof Error ? e.message : String(e));

export async function marketSnapshot(planId: string): Promise<SnapshotResult> {
  const plan = await prisma.plan.findUniqueOrThrow({ where: { id: planId }, include: { business: true } });
  const b = plan.business;
  const out: SnapshotResult = { recorded: [], unavailable: [], needs: [] };
  const facts: FactInput[] = [];
  const st = stateOf(b.state);
  const countyFact = await prisma.fact.findUnique({ where: { planId_key: { planId, key: "business.county" } } });
  const county = b.county ?? (countyFact?.status === "CONFIRMED" && countyFact.value ? String(countyFact.value) : null);
  const naics = b.naicsCode;
  const research = { status: "proposed" as const, source: "RESEARCH" as const };

  // SBA size standard (also validates the NAICS code).
  if (naics) {
    try {
      const v = await validateNaics(naics);
      if (!v.valid) out.needs.push(`a valid NAICS code (${naics} isn't in the SBA table; close codes: ${v.suggestions.map((x) => `${x.code} ${x.title}`).join("; ")})`);
      else {
        const { standard, source } = await sizeStandard(naics);
        if (standard) {
          const id = await cite(planId, "sba_size_standards", { ...source, snippet: `${standard.naics} ${standard.title}` });
          const text = standard.receiptsMillions !== null ? `$${standard.receiptsMillions} million in average annual receipts` : `${standard.employees?.toLocaleString("en-US")} employees`;
          facts.push({ key: "market.sba_size_standard", label: `SBA size standard for NAICS ${naics} (${standard.title})`, value: text, ...research, citationId: id });
        }
      }
    } catch (e) {
      out.unavailable.push({ source: "SBA size standards", reason: reason(e) });
    }
  } else out.needs.push("the NAICS code");

  if (!st) out.needs.push("the state");
  if (!county) out.needs.push("the county (ask the owner which county the business is in, then record business.county)");

  // BLS QCEW: county industry establishments, employment and pay.
  if (st && county && naics) {
    try {
      const area = await countyFips(st, county);
      if (!area) out.needs.push(`a county named "${county}" in ${st.name} (check the spelling)`);
      else {
        const q = await qcewCounty(area.fips, area.title, naics);
        if (q.industry) {
          const f = q.industry;
          const id = await cite(planId, "bls_qcew", { url: f.url, title: `Quarterly Census of Employment and Wages, ${f.year} annual averages, ${f.areaTitle}, NAICS ${f.industryCode} (private)`, publisher: "U.S. Bureau of Labor Statistics" });
          const broader = f.industryCode !== naics ? `; the broader group, because figures for ${naics} are suppressed` : "";
          const scope = `${f.areaTitle}, NAICS ${f.industryCode}${broader}, ${f.year}`;
          facts.push(
            { key: "market.county_industry_establishments", label: `Establishments in the industry (${scope})`, value: s(f.establishments), ...research, citationId: id },
            { key: "market.county_industry_employment", label: `People employed in the industry (${scope})`, value: s(f.employment), ...research, citationId: id },
            { key: "market.county_industry_avg_pay", label: `Average annual pay in the industry (${scope})`, value: String(Math.round(f.avgAnnualPay)), unit: "USD", ...research, citationId: id },
          );
          if (f.employmentChangePct !== null)
            facts.push({ key: "market.county_industry_employment_change", label: `Change in industry employment from the prior year (${scope})`, value: s(f.employmentChangePct), unit: "%", ...research, citationId: id });
        } else out.unavailable.push({ source: "BLS QCEW", reason: "The county's figures for this industry are suppressed for confidentiality." });
      }
    } catch (e) {
      out.unavailable.push({ source: "BLS QCEW", reason: reason(e) });
    }
  }

  // Census ACS + CBP (key required).
  if (st && (b.city || county)) {
    if (!censusConfigured()) out.unavailable.push({ source: "Census ACS and County Business Patterns", reason: "No CENSUS_API_KEY is set, so use cited web research for demographics." });
    else {
      try {
        const place = b.city ? await placeDemographics(st, b.city) : null;
        const cty = county ? await countyDemographics(st, county) : null;
        for (const [prefix, d] of [["market.city", place], ["market.county", cty]] as const) {
          if (!d) continue;
          const id = await cite(planId, "census_acs", { url: d.url, title: `American Community Survey 5-year estimates, ${d.year - 4}–${d.year}, ${d.name}`, publisher: "U.S. Census Bureau" });
          const scope = `${d.name}, ACS ${d.year - 4}–${d.year}`;
          facts.push({ key: `${prefix}_population`, label: `Population (${scope})`, value: s(d.population), ...research, citationId: id });
          if (d.medianHouseholdIncome !== null) facts.push({ key: `${prefix}_median_household_income`, label: `Median household income (${scope})`, value: s(d.medianHouseholdIncome), unit: "USD", ...research, citationId: id });
          if (d.medianAge !== null) facts.push({ key: `${prefix}_median_age`, label: `Median age (${scope})`, value: s(d.medianAge), unit: "years", ...research, citationId: id });
          if (d.bachelorsOrHigherPct !== null) facts.push({ key: `${prefix}_bachelors_pct`, label: `Adults 25+ with a bachelor's degree or higher (${scope})`, value: s(d.bachelorsOrHigherPct), unit: "%", ...research, citationId: id });
        }
        if (county && naics) {
          const area = await countyFips(st, county);
          const cbp = area ? await countyBusinessPatterns(area.fips, naics) : null;
          if (cbp) {
            const id = await cite(planId, "census_cbp", { url: cbp.url, title: `County Business Patterns ${cbp.year}, ${area!.title}, NAICS ${cbp.naics} (${cbp.label})`, publisher: "U.S. Census Bureau" });
            facts.push({ key: "market.county_cbp_establishments", label: `Establishments, County Business Patterns ${cbp.year} (NAICS ${cbp.naics})`, value: s(cbp.establishments), ...research, citationId: id });
          }
        }
      } catch (e) {
        out.unavailable.push({ source: "Census", reason: e instanceof SourceUnavailable ? e.message : reason(e) });
      }
    }
  }

  if (facts.length) out.recorded = await upsertFacts(planId, facts);
  return out;
}
