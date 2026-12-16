Goal: the profile's header block: company name and one primary contact (name, email, city and state, phone).

These are facts, not prose. Check `business.name`, `business.contact_person`, `business.email`, `business.phone` and `business.city_state`; ask for whatever is missing in one question. The draft is a single line per item using tokens, e.g. `**Contact:** {{fact:business.contact_person}} · {{fact:business.email}} · {{fact:business.phone}}`.
