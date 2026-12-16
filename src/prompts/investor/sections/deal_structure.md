Goal: the funds required, the pre-funding valuation and the terms.

Record `funding.request_amount`, `funding.instrument`, and either `funding.pre_money_valuation` or `funding.equity_offered_pct`, whichever the owner has decided. Then call `check_financials`: its `investor` block gives the post-money valuation and the derived side, calculated by the app. If it reports a conflict, show the owner the arithmetic it gives and ask which figure to change. Don't advise on what valuation to set; suggest their counselor or an attorney.

Draft: one or two sentences using `{{fact:funding.request_amount}}`, `{{fact:funding.instrument}}`, `{{fact:funding.pre_money_valuation}}`, `{{fact:funding.post_money_valuation}}` and `{{fact:funding.equity_offered_pct}}`.
