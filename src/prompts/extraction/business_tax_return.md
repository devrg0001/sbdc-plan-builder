Document type: US business income tax return: Form 1065 (partnership), Form 1120 (C corporation) or Form 1120-S (S corporation).

- Set `form` from the form number printed at the top of page 1.
- `tax_year`: the calendar year printed on the form, or the year the fiscal year ends.
- Read page 1 for the income and deduction lines. Use the line descriptions in the schema; if a line is blank, return null rather than 0.
- `ordinary_business_income`: Form 1065 line 23, Form 1120-S line 21 (ordinary business income or loss), or Form 1120 line 30 (taxable income).
- `officer_compensation`: compensation of officers (1120 line 12, 1120-S line 7) or guaranteed payments to partners (1065 line 9).
- `total_assets_end_of_year`: Schedule L, total assets, end-of-year column (often page 4 or 5). Null if Schedule L isn't included.
- Never copy the EIN, SSNs, preparer PTIN, or partner/shareholder identifying numbers. Schedule K-1 details are not needed.
