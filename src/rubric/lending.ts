import type { RubricTemplateDef } from "./types";

/**
 * Lending track rubric — transcribed from templates/Business Plan Outline and Checklist.doc.
 * `text` is verbatim from the checklist. Items with origin SBA_PRACTICE are not on the scoring
 * sheet but appear in the Finestkind sample and are expected by lenders.
 */
export const lendingRubric: RubricTemplateDef = {
  key: "sbdc-lending",
  version: 1,
  track: "LENDING",
  name: "SBDC Business Plan Rubric (lending)",
  sourceFile: "Business Plan Outline and Checklist.doc",
  sections: [
    {
      key: "cover_page",
      title: "Cover Page",
      exportHeading: "Cover Page",
      description: "All information present.",
      items: [
        { key: "business_name", text: "Business name", satisfiedBy: ["OWNER_INPUT"], requiredFacts: ["business.name"] },
        { key: "logo", text: "Company logo (optional)", optional: true, satisfiedBy: ["UPLOAD"], guidance: "Offer to add a logo; skip if they don't have one." },
        { key: "owner_names", text: "Name(s) of the owner(s)", satisfiedBy: ["OWNER_INPUT"], requiredFacts: ["people.owners"], example: "Mike Swan and Tom Gosling" },
        { key: "date", text: "Date", satisfiedBy: ["EXPORT"], guidance: "Filled automatically with the month and year of export." },
      ],
    },
    {
      key: "table_of_contents",
      title: "Table Of Contents",
      exportHeading: "Table of Contents",
      items: [
        { key: "major_sections", text: "Includes each major section.", satisfiedBy: ["EXPORT"] },
        { key: "page_numbers", text: "Includes page numbers.", satisfiedBy: ["EXPORT"] },
        { key: "organized", text: "Organized and neat.", satisfiedBy: ["EXPORT"] },
      ],
    },
    {
      key: "executive_summary",
      title: "Executive Summary",
      exportHeading: "Executive Summary",
      styleRef: "finestkind#executive_summary",
      description: "Drafted last, from the confirmed content of the other sections.",
      items: [
        { key: "owners_stated", text: "Owners/Management team stated", satisfiedBy: ["DERIVED"], requiredFacts: ["people.owners"] },
        { key: "brief_description", text: "A brief description of business is easy to understand", satisfiedBy: ["DERIVED"] },
        { key: "purpose", text: "Purpose of the business plan stated (financing request)", satisfiedBy: ["DERIVED"], requiredFacts: ["funding.loan_amount", "funding.purpose"] },
        { key: "use_of_funds", text: "Contains a quick breakdown of the project (use of funds)", satisfiedBy: ["DERIVED", "FINANCIAL_MODEL"], requiredFacts: ["funding.uses"] },
      ],
    },
    {
      key: "business_description",
      title: "Business Description",
      exportHeading: "Description of the Business",
      styleRef: "finestkind#description_of_the_business",
      items: [
        { key: "contact_info", text: "Basic information (address, phone number, website, email, etc.)", satisfiedBy: ["OWNER_INPUT"], requiredFacts: ["business.address", "business.phone", "business.email"], example: "2456 Main Street, Beachtown, NC · 910-555-1717 · finestkindseafoods.com" },
        { key: "legal_form", text: "Legal form (LLC, partnership, corporation, etc.) - be specific", satisfiedBy: ["OWNER_INPUT", "UPLOAD"], requiredFacts: ["business.legal_form", "business.formation_state"], guidance: "Ask the exact entity type and state of formation; an S-corp election counts. A filing upload can confirm it.", example: "North Carolina LLC, taxed as an S corporation" },
        { key: "history", text: "History/background of the business", satisfiedBy: ["OWNER_INPUT"], requiredFacts: ["business.start_date"], guidance: "For startups: how the idea came about and what has been done so far. For existing businesses: start date and key milestones.", example: "Began September 1989 as a retail fish counter; added wholesale delivery in 2010." },
        { key: "products_services", text: "Product/services offered are described clearly", satisfiedBy: ["OWNER_INPUT"], requiredFacts: ["offering.description"] },
        { key: "menu_prices", text: "Product/Service “menu” included – prices addressed", satisfiedBy: ["OWNER_INPUT", "UPLOAD"], requiredFacts: ["offering.price_list"], guidance: "Ask for the main products/services with prices. Never estimate a price.", example: "Haddock fillet $12.99/lb · Lobster (1.25 lb) $18 · Wholesale cod $7.50/lb" },
        { key: "operations", text: "Operations detailed (hours, staffing model, other logistical items)", satisfiedBy: ["OWNER_INPUT"], requiredFacts: ["operations.hours", "people.employees"], guidance: "Hours, who works when, wages, suppliers, delivery. Covers the sample plans' Personnel section.", example: "Mon–Sat 10am–8pm, 2 part-time counter staff at $15/hr" },
        { key: "geographic_reach", text: "Geographical “reach” of the business is explained", satisfiedBy: ["OWNER_INPUT"], requiredFacts: ["market.service_area"], example: "Customers within 25 miles of Beachtown" },
      ],
    },
    {
      key: "location_analysis",
      title: "Location Analysis",
      exportHeading: "Facility / Location",
      styleRef: "finestkind#facility_location",
      items: [
        { key: "facility", text: "Description of facility: address, hours, zoning, etc. (or mobile/service based)", satisfiedBy: ["OWNER_INPUT", "UPLOAD"], requiredFacts: ["facility.address", "facility.square_feet", "facility.zoning"], example: "2,000 sq ft one-story building, zoned commercial" },
        { key: "advantages_disadvantages", text: "Advantages/disadvantages of location", satisfiedBy: ["OWNER_INPUT", "RESEARCH"] },
        { key: "nearby_context", text: "Relevant businesses, neighborhoods close to businesses discussed", satisfiedBy: ["RESEARCH", "OWNER_INPUT"], guidance: "Propose nearby anchors and traffic generators from research; owner confirms." },
        { key: "rents_costs", text: "Rents/costs", satisfiedBy: ["OWNER_INPUT", "UPLOAD"], requiredFacts: ["lease.monthly_rent", "lease.term"], guidance: "Use the actual lease or quote. Never estimate rent.", example: "$950/month, 3-year lease with option to buy for $200,000" },
      ],
    },
    {
      key: "management_team",
      title: "Management Team",
      exportHeading: "Management",
      styleRef: "finestkind#management",
      items: [
        { key: "owner_backgrounds", text: "Background of owners described", satisfiedBy: ["OWNER_INPUT", "UPLOAD"], requiredFacts: ["people.owners"], guidance: "Resume upload helps. Ask about education and work history." },
        { key: "industry_experience", text: "Industry experience explained clearly", satisfiedBy: ["OWNER_INPUT", "UPLOAD"] },
        { key: "roles", text: "Roles/Responsibilities of ownership stated clearly", satisfiedBy: ["OWNER_INPUT"], example: "Mike runs the store and inventory; Tom develops wholesale accounts." },
        { key: "support_structure", text: "Support structure included – attorney, accountant, banker", satisfiedBy: ["OWNER_INPUT"], requiredFacts: ["people.advisors"], example: "Smith & Farley CPAs; Dewey & Howe, attorneys; SBDC counselor" },
      ],
    },
    {
      key: "market_analysis",
      title: "Market Analysis",
      exportHeading: "Description of the Market",
      styleRef: "service#description_of_the_market",
      items: [
        { key: "industry_background", text: "Industry background", satisfiedBy: ["RESEARCH"] },
        { key: "growth_trends", text: "Growth and trends in the industry currently taking place", satisfiedBy: ["RESEARCH"] },
        { key: "challenges", text: "Industry challenges/issues identified and addressed", satisfiedBy: ["RESEARCH", "OWNER_INPUT"], guidance: "Research names the challenges; the owner explains how they will handle them." },
        { key: "target_market", text: "Target market – primary (and secondary) customer profiles identified", satisfiedBy: ["OWNER_INPUT"], requiredFacts: ["market.primary_customer"] },
        { key: "customer_profiles", text: "Customer profiles described in detail – age, income, education, geography, etc", satisfiedBy: ["RESEARCH", "OWNER_INPUT"], guidance: "Census ACS demographics for the service area; owner confirms fit." },
        { key: "regulations", text: "Required regulations, certifications, registrations listed and explained", satisfiedBy: ["RESEARCH", "OWNER_INPUT"], guidance: "List licenses/permits from research; ask which the owner already holds." },
      ],
    },
    {
      key: "competitor_analysis",
      title: "Competitor Analysis",
      exportHeading: "Competition",
      styleRef: "finestkind#competition",
      items: [
        { key: "competitors_listed", text: "List 3-4 closest competitors and background is provided on each", satisfiedBy: ["RESEARCH", "OWNER_INPUT"], requiredFacts: ["competitors.confirmed"], guidance: "Propose candidates from research; owner confirms and adds what they know." },
        { key: "pros_cons", text: "Description of competitors – pros/cons of each", satisfiedBy: ["RESEARCH", "OWNER_INPUT"] },
        { key: "competitive_advantage", text: "Competitive advantage/uniqueness of product/service explained", satisfiedBy: ["OWNER_INPUT"] },
      ],
    },
    {
      key: "marketing",
      title: "Marketing",
      exportHeading: "Marketing and Sales",
      styleRef: "service#marketing_and_sales",
      items: [
        { key: "strategy", text: "Marketing strategy outlined", satisfiedBy: ["OWNER_INPUT"] },
        { key: "channels", text: "Traditional, online, word of mouth, etc. advertising explained in detail", satisfiedBy: ["OWNER_INPUT"], requiredFacts: ["marketing.budget"], example: "Mass mailing to 7,250 households at 11.2¢/piece; free newspaper Business Brief" },
        { key: "fit_to_target", text: "Marketing strategy fits target customer groups", satisfiedBy: ["DERIVED", "COUNSELOR_REVIEW"] },
      ],
    },
    {
      key: "financial_section",
      title: "Financial Section",
      exportHeading: "Sources and Uses of Funding",
      styleRef: "finestkind#sources_and_uses",
      items: [
        { key: "startup_costs", text: "Start-up costs defined and explained", satisfiedBy: ["FINANCIAL_MODEL", "UPLOAD"], requiredFacts: ["funding.uses"], guidance: "Itemize from quotes and estimates the owner confirms." },
        { key: "sources_of_funding", text: "Sources of funding outlined", satisfiedBy: ["FINANCIAL_MODEL"], requiredFacts: ["funding.sources"] },
        { key: "loan_and_contribution", text: "Loan amount requested in addition to owner contribution", satisfiedBy: ["FINANCIAL_MODEL", "OWNER_INPUT"], requiredFacts: ["funding.loan_amount", "funding.owner_contribution"], guidance: "Sources must equal uses to the dollar." },
      ],
    },
    {
      key: "financial_projections",
      title: "Financial Projections",
      exportHeading: "Financial Projections",
      items: [
        { key: "year1_monthly", text: "1st Year: monthly (first 12 months post-loan)", satisfiedBy: ["FINANCIAL_MODEL"] },
        { key: "years2_3", text: "2nd and 3rd Year monthly, quarterly, or annual", satisfiedBy: ["FINANCIAL_MODEL"] },
        { key: "assumptions", text: "Assumptions for revenue and expenses are included", satisfiedBy: ["FINANCIAL_MODEL", "OWNER_INPUT"], guidance: "Every assumption is confirmed by the owner or traced to a document." },
      ],
    },
    {
      key: "financial_statements",
      title: "Financial Statements (supplementary)",
      exportHeading: "Financial Statements",
      description: "Not on the scoring sheet; included in the Finestkind sample and expected by lenders.",
      items: [
        { key: "opening_balance_sheet", text: "Opening day balance sheet", origin: "SBA_PRACTICE", satisfiedBy: ["FINANCIAL_MODEL"] },
        { key: "income_statement", text: "Income statement", origin: "SBA_PRACTICE", satisfiedBy: ["FINANCIAL_MODEL"] },
        { key: "cash_flow", text: "Cash-flow projections", origin: "SBA_PRACTICE", satisfiedBy: ["FINANCIAL_MODEL"] },
        { key: "break_even", text: "Break-even analysis", origin: "SBA_PRACTICE", satisfiedBy: ["FINANCIAL_MODEL"] },
        { key: "debt_service", text: "Debt service and debt service coverage ratio (DSCR)", origin: "SBA_PRACTICE", satisfiedBy: ["FINANCIAL_MODEL"], requiredFacts: ["funding.loan_rate", "funding.loan_term_months"] },
        { key: "supporting_documents", text: "Supporting documents and sources (appendix)", origin: "SBA_PRACTICE", satisfiedBy: ["EXPORT", "UPLOAD"], optional: true },
      ],
    },
    {
      key: "structure",
      title: "Structure",
      output: "review",
      description: "Scored by the counselor. Automated lint hints assist but never mark these confirmed.",
      items: [
        { key: "headings", text: "Clearly defined section headings", satisfiedBy: ["COUNSELOR_REVIEW", "EXPORT"] },
        { key: "concise_paragraphs", text: "Short and concise paragraphs", satisfiedBy: ["COUNSELOR_REVIEW"] },
        { key: "business_style", text: "Business style of writing", satisfiedBy: ["COUNSELOR_REVIEW"] },
        { key: "typos", text: "Minimal typographical errors", satisfiedBy: ["COUNSELOR_REVIEW"] },
        { key: "grammar", text: "Spelling, grammar, sentence structure", satisfiedBy: ["COUNSELOR_REVIEW"] },
      ],
    },
  ],
};
