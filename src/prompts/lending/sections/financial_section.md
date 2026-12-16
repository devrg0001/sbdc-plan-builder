<!-- style: finestkind#sources_and_uses -->
Goal: start-up costs, how they'll be paid for, and the loan request alongside the owner's contribution.

Collect as facts:
- Each start-up cost or project use, with its amount: equipment, build-out or renovations, inventory, deposits, licenses, opening marketing, working capital, reserve. Record them together as `funding.uses` (value: a list such as "Espresso machine and grinders: 18,500; Roaster: 32,000; …"), plus individual facts for large items. Ask where each figure came from (a quote, an estimate) and suggest uploading quotes later.
- The loan amount requested and its type (SBA 7(a), term loan, line of credit): `funding.loan_amount`, `funding.purpose`.
- The owner's cash contribution: `funding.owner_contribution`. Lenders typically expect a meaningful equity injection, often 10–20% or more of the project for a startup; ask, and if it's very low, mention it gently.
- Other sources (family loans, grants): `funding.sources`.

Don't add the figures up or state totals; the app's financial engine will build the Sources and Uses table and check that it balances. If the owner's numbers obviously don't line up (the loan plus contribution clearly differs from the costs they listed), point out the gap and ask.

Draft a short paragraph (60–120 words) explaining what the funds are for, with tokens, and note that the Sources and Uses table follows.
