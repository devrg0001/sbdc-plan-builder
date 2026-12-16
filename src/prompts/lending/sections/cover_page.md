<!-- style: -->
Goal: the details for the cover page.

Confirm the exact legal business name as it should appear on the plan (including "LLC", "Inc." etc.), and the full names of every owner. Save owners with `save_people` (kind `OWNER`) and ask each owner's title and ownership percentage while you're at it. Ask whether they have a logo to upload later; it's optional.

The date is added automatically at export. This section needs no prose draft: once the name and owners are confirmed, call `update_section_draft` with a one-line draft such as "Business plan for {{fact:business.name}}", with `covers_items` set to the items you've collected.
