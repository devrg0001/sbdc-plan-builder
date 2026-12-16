Document type: profit & loss statement, income statement, or IRS Schedule C (Profit or Loss From Business).

- Set `form` to `schedule_c` for a Schedule C, `profit_and_loss` for an accountant- or software-prepared P&L, otherwise `other_tax_return`.
- Set `prepared_with` to `quickbooks` for a QuickBooks report (it usually has the company name, "Profit and Loss", the date range and "Accrual Basis" or "Cash Basis" in the header or footer). Set `accounting_basis` from that line if printed.
- Schedule C mapping: total revenue = line 3 (gross receipts less returns), or line 1 if line 3 is blank; put line 1 itself in `revenue_lines`; cost of goods sold = line 4; gross profit = line 7 (gross income); expense lines = lines 8 through 27 as printed (use the line's printed label, e.g. "Advertising"); total expenses = line 28; net income = line 31 (net profit or loss).
- QuickBooks mapping: total revenue = "Total Income"; cost of goods sold = "Total Cost of Goods Sold"; gross profit = "Gross Profit"; total expenses = "Total Expenses"; net income = "Net Income". Lines are the accounts listed under Income and Expenses; for a sub-account group, copy only the group's "Total …" line, not its children, so lines add up to the total. "Other Income" and "Other Expenses" sections go in `notes` with their amounts, not in the lines.
- If the report shows several periods (columns), extract the most recent full year (or the "Total" column if it covers one year) and say which in `notes`.
- A spreadsheet or CSV export has no pages: set every page to null.
