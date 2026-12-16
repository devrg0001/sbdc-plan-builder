import type { RubricTemplateDef } from "./types";

/**
 * Investor track — two outputs sharing one fact base:
 *  - "profile": Early Stage Firm Client Profile (templates/Sample Early Stage Profile Equity.doc), max 3 pages.
 *  - "deck":    Investor pitch (templates/Investor Pitch Template.pptx), 1 slide per topic (2 max).
 * Item text is verbatim from each template's field/slide prompts.
 */
export const investorRubric: RubricTemplateDef = {
  key: "sbdc-investor",
  version: 1,
  track: "INVESTOR",
  name: "Early-stage client profile + investor pitch",
  sourceFile: "Sample Early Stage Profile Equity.doc; Investor Pitch Template.pptx",
  sections: [
    // ───────────── Client profile (16 labelled fields + header) ─────────────
    { key: "profile_header", title: "Profile header", output: "profile", items: [
      { key: "company_name", text: "Company name", satisfiedBy: ["OWNER_INPUT"], requiredFacts: ["business.name"] },
      { key: "contact", text: "Primary contact name, email, location, phone", satisfiedBy: ["OWNER_INPUT"], requiredFacts: ["business.contact_person", "business.email", "business.phone"] },
    ]},
    { key: "venture_concept", title: "Venture Concept", output: "profile", items: [
      { key: "concept", text: "Describe concept and commercialization strategy", satisfiedBy: ["OWNER_INPUT"] },
    ]},
    { key: "background", title: "Background", output: "profile", items: [
      { key: "origin", text: "Describe what led to creation of the company", satisfiedBy: ["OWNER_INPUT"] },
    ]},
    { key: "company_team", title: "Company Team", output: "profile", items: [
      { key: "team", text: "Briefly list key team, roles, and experience", satisfiedBy: ["OWNER_INPUT", "UPLOAD"], requiredFacts: ["people.owners"] },
    ]},
    { key: "technology", title: "Technology", output: "profile", items: [
      { key: "differentiator", text: "Describe key technology differentiating company from its competition", satisfiedBy: ["OWNER_INPUT"] },
    ]},
    { key: "targeted_markets", title: "Targeted Markets", output: "profile", items: [
      { key: "market_and_segments", text: "Describe entire market as well as segment(s) company will capture", satisfiedBy: ["RESEARCH", "OWNER_INPUT"] },
    ]},
    { key: "competition", title: "Competition", output: "profile", items: [
      { key: "competitors", text: "List key competitors, direct (or indirect if appl.)", satisfiedBy: ["RESEARCH", "OWNER_INPUT"], requiredFacts: ["competitors.confirmed"] },
    ]},
    { key: "product_line", title: "Product Line", output: "profile", items: [
      { key: "strategy", text: "Briefly detail product strategy", satisfiedBy: ["OWNER_INPUT"] },
    ]},
    { key: "commercialization", title: "Commercialization", output: "profile", items: [
      { key: "go_to_market", text: "Describe how company will reach its market segment(s) and when", satisfiedBy: ["OWNER_INPUT"] },
    ]},
    { key: "forecast_results", title: "Forecast Results", output: "profile", items: [
      { key: "five_year", text: "5-year revenue and expense forecast", satisfiedBy: ["FINANCIAL_MODEL"] },
    ]},
    { key: "achievements", title: "Achievements To-Date", output: "profile", items: [
      { key: "milestones", text: "Briefly describe key accomplishments and milestones met", satisfiedBy: ["OWNER_INPUT"] },
    ]},
    { key: "founder_funding", title: "Founder Funding To-Date", output: "profile", items: [
      { key: "founder_cash_noncash", text: "Founder cash and non-cash investment to date", satisfiedBy: ["OWNER_INPUT"], requiredFacts: ["funding.founder_cash", "funding.founder_noncash"] },
    ]},
    { key: "non_founder_funding", title: "Non-Founder Funding To-Date", output: "profile", items: [
      { key: "outside_funding", text: "Funding from related and unrelated investors to date", satisfiedBy: ["OWNER_INPUT"], requiredFacts: ["funding.outside_to_date"] },
    ]},
    { key: "deal_structure", title: "Financial Req'ts. and Deal Structure", output: "profile", items: [
      { key: "terms", text: "List funds required, pre-funding valuation & terms", satisfiedBy: ["OWNER_INPUT", "FINANCIAL_MODEL"], requiredFacts: ["funding.request_amount", "funding.pre_money_valuation", "funding.equity_offered_pct", "funding.instrument"] },
    ]},
    { key: "exit_plan", title: "Investor Exit Plan", output: "profile", items: [
      { key: "returns", text: "Describe plans for returns on investments", satisfiedBy: ["OWNER_INPUT"] },
    ]},
    { key: "use_of_proceeds", title: "Uses of Financial Proceeds", output: "profile", items: [
      { key: "uses", text: "How proceeds will be used", satisfiedBy: ["OWNER_INPUT", "FINANCIAL_MODEL"], requiredFacts: ["funding.uses"] },
    ]},
    { key: "outside_advisors", title: "Outside Advisors", output: "profile", items: [
      { key: "advisors", text: "List names and firms", satisfiedBy: ["OWNER_INPUT"], requiredFacts: ["people.advisors"] },
    ]},

    // ───────────── Pitch deck (topic order from the template) ─────────────
    { key: "deck_company_background", title: "Company Background", output: "deck", items: [
      { key: "name_entity", text: "Company Name; type of legal entity, date incorporated; web site address", satisfiedBy: ["OWNER_INPUT"], requiredFacts: ["business.name", "business.legal_form"] },
      { key: "leadership", text: "Key Managers: Names, Titles", satisfiedBy: ["OWNER_INPUT"], requiredFacts: ["people.owners"] },
      { key: "contact", text: "Key Contact: Mailing/e-mail address, phone #'s", satisfiedBy: ["OWNER_INPUT"] },
    ]},
    { key: "deck_executive_summary", title: "Executive Summary", output: "deck", items: [
      { key: "description", text: "What is your product or service? Stage of development? What is unique or distinct?", satisfiedBy: ["DERIVED"] },
      { key: "funding_request", text: "Dollar level of funding requested; use of proceeds", satisfiedBy: ["DERIVED"], requiredFacts: ["funding.request_amount"] },
    ]},
    { key: "deck_management_team", title: "Management Team", output: "deck", items: [
      { key: "experience", text: "Key personnel (as a group); highlight collective industry experience; past successes", satisfiedBy: ["OWNER_INPUT", "UPLOAD"] },
      { key: "ownership", text: "Summarize key equity ownership; capital contributed by management team", satisfiedBy: ["OWNER_INPUT"], requiredFacts: ["funding.founder_cash"] },
    ]},
    { key: "deck_customers_needs", title: "Customers & Needs", output: "deck", items: [
      { key: "customer", text: "Who is your customer (user)? Demographics; motivations (why buy product?); how frequent? In what situations or context?", satisfiedBy: ["OWNER_INPUT", "RESEARCH"] },
      { key: "validation", text: "Any market research or independent validation", satisfiedBy: ["OWNER_INPUT", "RESEARCH"] },
    ]},
    { key: "deck_market_channels", title: "Market, Channels, Internet", output: "deck", items: [
      { key: "market_size", text: "Describe market; current product/service choices; market size", satisfiedBy: ["RESEARCH"] },
      { key: "channels", text: "Where are products/services available? How are they distributed?", satisfiedBy: ["OWNER_INPUT"] },
      { key: "internet", text: "What is the role of the internet?", satisfiedBy: ["OWNER_INPUT"] },
    ]},
    { key: "deck_value_proposition", title: "Value Proposition – Your Solution", output: "deck", items: [
      { key: "solution", text: "How does it solve the customer problem? What gives your company a competitive edge?", satisfiedBy: ["OWNER_INPUT"] },
      { key: "unique_reason", text: "What makes your business unique? How can this be sustained/insulated? What is the expected lifecycle of your product or service?", satisfiedBy: ["OWNER_INPUT"] },
    ]},
    { key: "deck_competition", title: "Competition / Barriers to Entry", output: "deck", items: [
      { key: "competitors", text: "Major competitors: market share (%, $), advantage, vulnerabilities", satisfiedBy: ["RESEARCH", "OWNER_INPUT"], requiredFacts: ["competitors.confirmed"] },
      { key: "barriers", text: "Barriers to entry", satisfiedBy: ["OWNER_INPUT"] },
    ]},
    { key: "deck_risk_factors", title: "Risk Factors", output: "deck", items: [
      { key: "risks", text: "What are the primary risk factors? (technology shifts, government/regulatory policy, labor market, business climate, product liability, computer crime, other)", satisfiedBy: ["OWNER_INPUT", "RESEARCH"] },
    ]},
    { key: "deck_financial_overview", title: "Financial Overview", output: "deck", items: [
      { key: "projections", text: "Projected revenues and expenses; when will company break even in terms of profitability and cash flow?", satisfiedBy: ["FINANCIAL_MODEL"] },
      { key: "capital_requirements", text: "Capital requirements: equipment, operating expenses, intellectual property", satisfiedBy: ["FINANCIAL_MODEL", "OWNER_INPUT"] },
    ]},
    { key: "deck_funding_sought", title: "Funding Sought – Use of Proceeds", output: "deck", items: [
      { key: "request", text: "$ level requested; use of proceeds", satisfiedBy: ["FINANCIAL_MODEL"], requiredFacts: ["funding.request_amount", "funding.uses"] },
      { key: "equity", text: "Describe ownership received from investment", satisfiedBy: ["FINANCIAL_MODEL"], requiredFacts: ["funding.equity_offered_pct", "funding.pre_money_valuation"] },
    ]},
    { key: "deck_partnerships", title: "Alliances or Partnerships", output: "deck", items: [
      { key: "partnerships", text: "Joint ventures, marketing alliances, licensing, selling/distribution agreements, channel partnerships, software agreements, other", satisfiedBy: ["OWNER_INPUT"], optional: true },
    ]},
    { key: "deck_manufacturing", title: "Manufacturing, Quality, Regulatory", output: "deck", description: "Only complete this page if your business idea is a product, not a service.", items: [
      { key: "manufacturing", text: "Where is product manufactured? Cost of goods analysis", satisfiedBy: ["OWNER_INPUT"], appliesWhen: "product_business" },
      { key: "quality", text: "Quality control and quality assurance requirements/status", satisfiedBy: ["OWNER_INPUT"], appliesWhen: "product_business" },
      { key: "regulatory", text: "Any regulatory approvals required? Permits/licenses required?", satisfiedBy: ["OWNER_INPUT", "RESEARCH"], appliesWhen: "product_business" },
    ]},
    { key: "deck_exit_strategy", title: "Exit Strategy", output: "deck", items: [
      { key: "repayment", text: "Describe repayment terms to investor", satisfiedBy: ["OWNER_INPUT"] },
    ]},
    { key: "deck_final_thoughts", title: "Final Thoughts", output: "deck", items: [
      { key: "anything_else", text: "What have we forgotten? Add anything else you believe would be helpful", satisfiedBy: ["OWNER_INPUT"], optional: true },
    ]},
    // Listed on the template's "Summary of Points" slide but with no slide of their own (open question Q5).
    { key: "deck_optional_topics", title: "Optional topics (from template summary)", output: "deck", items: [
      { key: "brands_gtm", text: "Brands & Go-to-Market Strategy", origin: "TEMPLATE", optional: true, satisfiedBy: ["OWNER_INPUT"] },
      { key: "pipeline_infrastructure", text: "Pipeline & Infrastructure", origin: "TEMPLATE", optional: true, satisfiedBy: ["OWNER_INPUT"] },
      { key: "intellectual_property", text: "Intellectual Property", origin: "TEMPLATE", optional: true, satisfiedBy: ["OWNER_INPUT"] },
    ]},
  ],
};
