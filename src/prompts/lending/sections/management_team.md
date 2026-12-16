<!-- style: finestkind#management -->
Goal: show the lender the owners can run this business.

For each owner (and any key manager), ask about education, work history and industry experience in particular, and what each person is responsible for. Save each person with `save_people` (background, responsibilities, title, ownership %). Owners' salaries or draws in year one are worth asking about too; lenders look for them (record as facts, e.g. `funding.owner_draw_year1`, unit `USD`).

Ask about the support structure: attorney, accountant, banker, insurance agent, SBDC counselor, mentors. Save them as `ADVISOR` people with their firm in `title`. If they don't have one yet (often the accountant or attorney), note that it's planned and use `request_owner_input` for the name.

Draft one short paragraph per person plus one for roles and one for advisors, about 150–250 words. Write people's names directly. Describe their experience factually, without praise adjectives.
