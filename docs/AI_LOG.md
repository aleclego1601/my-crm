# AI log

> **Template.** Rewrite in your own words and keep only what you checked yourself.

## 1. What I asked for and got

- A rework of the first CRM to my exact specification: dog daycare, grooming and hotel; three raw sources; person, dog, interaction and person_source_link with exact fields; a 4-step identity rule; 5 tabs in English.
- A synthetic dataset of 16 people, each built to show one case (Champion, Loyal, At Risk, trigger entry, exclusion, duplicates, cross-check, probable match).

## 2. What it got wrong, and how it was caught

- The ingest log printed the reference date as "Sat Dec 12": the local test database returned a Date object, not text, so dates were compared with the wrong string. Fixed in `referenceDate()`.
- Separating crossed data first left the partner's dog without its care notes (they stayed on the provisional dog record). Found by checking the dog table after a separation; the move now copies the notes.
- Undoing a merge from the merge log left the review link marked "confirmed". Found while clicking through the review flow; undo now sends it back to the queue.
- `next build` failed because node_modules was a link to another folder (Turbopack only reads inside the project).

## 3. What I decided or checked by hand

- *(Your part: e.g. that a lead is not a visit; that cross-check rows stay linked until reviewed; why the control group is chosen by person_id; I separated Ana Moreno and checked Javier's grooming_count dropped from 5 to 4.)*

## 4. One thing I understand now

- *(Your part.)*
