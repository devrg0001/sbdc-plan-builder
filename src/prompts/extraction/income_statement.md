Document type: profit & loss statement, income statement, or IRS Schedule C (Profit or Loss From Business).

- Set `form` to `schedule_c` for a Schedule C, `profit_and_loss` for an accountant- or software-prepared P&L, otherwise `other_tax_return`.
- Schedule C mapping: total revenue = line 3 (gross receipts less returns), or line 1 if line 3 is blank; put line 1 itself in `revenue_lines`; cost of goods sold = line 4; gross profit = line 7 (gross income); expense lines = lines 8 through 27 as printed (use the line's printed label, e.g. "Advertising"); total expenses = line 28; net income = line 31 (net profit or loss).
- If the P&L shows several periods (columns), extract the most recent full year and say which in `notes`.
