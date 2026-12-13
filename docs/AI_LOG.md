# AI log

> Sections 1 and 2 are a factual record of the work with the AI assistant. Sections 3 and 4 must be written by me, in my own words.

## 1. What I asked for and got

- A CRM for a dog business built from the brief and the technical guide: three raw sources (grooming, daycare, web leads), a `person` / `dog` / `interaction` / `person_source_link` model, a 4-step identity rule, five tabs in English, deployed on Vercel with Supabase.
- Two business lines kept apart everywhere: grooming and daycare (the hotel was dropped in favour of daycare).
- Five exclusive lifecycle stages (New Leads, New Customers, Loyals, Champions, At Risk), each with its own action, and an automatic welcome journey for New Customers with a 20 % control group: daycare message on day 21, grooming on day 42.
- Contact rules so messages never overlap (1 per 30 days, never the same twice, journey first, a priority order), and sending from the CRM (demo log, test inbox, Outlook, WhatsApp links).
- A synthetic dataset: 21 named scenarios plus 110 background customers with defects put in on purpose, and `data/DEFECTS.md` as the answer key (702 rows → 137 people expected and obtained).
- Corrections after checking the brief: no discounts outside New Leads, Champions as the top 10 % by value, a defined stop for At Risk, daycare as a phone-only source, pagination, a one-page README.

## 2. What it got wrong, and how it was caught

- **Wrong subject on the journey send.** After visiting the Champions send page, the journey send page still showed the Champions subject and text. Next.js keeps visited pages alive, so the form kept its old state. Caught from a screenshot of a real send; fixed by resetting the form whenever the audience changes, and checked again in the browser.
- **Discounts the brief does not allow.** The first journey messages offered "second day half price" and a free nail trim to people who had already paid. Caught when checking the CRM against the brief (only prospects justify an incentive); removed.
- **Champions defined by line usage, not by value.** "Uses both lines" is not "top customers". Caught in the same check; now the top 10 % by spend.
- **Old and new stages shown side by side.** Contacts and the Overview still showed the old prospect / first-time / repeat / lapsed labels after the five stages were introduced, so the "Loyals" filter returned 0 people. Caught by a browser test of pagination; every screen now uses the five stages.
- **Adding scenarios renumbered everybody.** Person ids follow arrival order, so a new early row moved people in and out of the control group (person_id divisible by 5). Caught when the journey numbers changed for no reason; new named scenarios are always added last.
- **Answer key off by one.** The first DEFECTS.md predicted 141 people on a test seed and the ingest gave 140: one customer's only row had their phone typed in the name field, so they were not an extra person. Caught by comparing the two counts; the key now accounts for it.
- **Reference date printed as "Sat Dec 12".** The local database returned a Date object instead of text. Fixed in `referenceDate()`.
- **Care notes lost on "Separate".** Separating crossed data left the partner's dog without its notes. Found by checking the dog table after a separation.
- **Undo left a review "confirmed".** Undoing a merge did not send the review back to the queue. Found while clicking through the review flow.
- **Build failed** because `node_modules` was a link to another folder, which Turbopack does not follow.

## 3. What I decided or checked by hand

✍ WRITE HERE IN YOUR OWN WORDS: …

Prompts to guide you (delete them when you are done):
- Which business decisions were yours and why? For example: redefining Loyals around ONE line, dropping the hotel for daycare, asking for a frequency cap so messages never overlap, or questioning whether day 21 was too early (which led to day 42 for grooming).
- What did you check yourself in the app, and what did you find? For example: the journey send that went out with the Champions subject, or a review you confirmed or separated and the counts you saw change.
- Where did you disagree with or correct the AI?

## 4. One thing I understand now

✍ WRITE HERE IN YOUR OWN WORDS: …

Prompts to guide you (delete them when you are done):
- What do you understand now about identity resolution (why rows are not customers) that you did not before?
- Why does a journey need a control group, and why can it not be measured yet with this data?
- What would you do differently if you started again?
