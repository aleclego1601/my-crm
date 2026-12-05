import { Card, PageHeader, Table, Td } from "@/components/ui";

const SOURCES = [
  { t: "source_bookings", row: "one boarding / grooming / daycare booking, as it arrived", id: "booking_id", fields: "owner_name, email, phone, city, dog_name, service, booked_at (yyyy-mm-dd), price_eur, marketing_email_opt_in, sms_opt_in" },
  { t: "source_vet", row: "one vet clinic visit", id: "visit_id", fields: "owner_full_name, mobile, city, dog_name, microchip, treatment, visit_date (dd/mm/yyyy), amount_eur (decimal comma), next_due_date. NO email." },
  { t: "source_shop", row: "one till ticket", id: "ticket_id", fields: "customer_email, sold_at, product, category, amount_eur. No name, no phone." },
  { t: "source_adoptions", row: "one adoption application from the web form", id: "application_id", fields: "applicant_name, email, phone, city, shelter_dog_id, submitted_on, status, newsletter_opt_in, opt_in_confirmed" },
];

const CORE = [
  { t: "contact", row: "one real person, customer or prospect", key: "contact_id (minted by the CRM)", fields: "first_name, last_name, email_norm, phone_norm, city, merged_into → contact" },
  { t: "contact_source_link", row: "one source row resolved into one person", key: "link_id · unique (source_name, source_row_id)", fields: "contact_id, original_contact_id, match_pass, match_method, match_score, flagged, duplicate_of_row_id" },
  { t: "contact_identifier", row: "one email / phone / name+city seen on one source row", key: "identifier_id", fields: "contact_id, kind, value_norm, source_name, source_row_id" },
  { t: "interaction", row: "one thing that happened", key: "interaction_id · unique (source_name, source_row_id)", fields: "contact_id, occurred_at, type, service_line, amount_eur, channel, detail, dog_name, microchip, next_due_at" },
  { t: "consent_record", row: "one opt-in or opt-out, per channel", key: "consent_id", fields: "contact_id, channel (email|sms), status, captured_at, confirmed_at, source row" },
  { t: "segment", row: "one audience RULE (not a list)", key: "segment_id", fields: "name, channel, criteria (JSON), activation_play" },
  { t: "review_queue", row: "one pass-4 suggestion waiting for a human", key: "review_id", fields: "source row, contact_id, candidate_contact_id, reason, status" },
  { t: "merge_log", row: "one merge, reversible", key: "merge_id", fields: "survivor_id, merged_id, match_pass, reason, undone_at" },
  { t: "shelter_dog", row: "one dog in the shelter", key: "shelter_dog_id", fields: "name, breed, size, intake_date, status" },
];

const VIEWS = [
  { v: "contact_profile", what: "Derived attributes per active contact: recency, frequency, value (all-time and 12 m), services used, lifecycle stage, RFM scores, value decile, value cluster, service persona, next vaccination due, usual grooming weekday, current consent." },
  { v: "audience_email / audience_sms", what: "contact_profile filtered to people with granted consent AND a usable address for that channel. The only views a segment can read." },
  { v: "contact_consent", what: "Current consent = most recent consent_record per contact and channel." },
  { v: "contact_dog", what: "Dogs per contact, derived from the interactions that carry a dog." },
  { v: "dq_summary", what: "The six data quality numbers and their denominators." },
  { v: "identity_pass_summary", what: "Source rows per pass and method: the identity sentence." },
];

export default function DataModelPage() {
  return (
    <>
      <PageHeader
        title="Data model"
        subtitle="What Barkwell needs to remember, what each thing is, and how the things connect. Three kinds of table: the person, the things that happen, and the raw sources with the link table between them."
      />
      <div className="space-y-6">
        <Card title="Diagram">
          <pre className="overflow-x-auto rounded bg-slate-900 p-4 text-[12px] leading-5 text-slate-100">{`
 RAW SOURCES (untouched)                LINK (the decision)                 THE PERSON
 ┌──────────────────┐
 │ source_bookings  │──┐
 ├──────────────────┤  │   ┌───────────────────────────┐  N:1   ┌──────────────────────────┐
 │ source_vet       │──┼──▶│ contact_source_link       │───────▶│ contact                  │◀─┐ merged_into
 ├──────────────────┤  │   │ source_name+source_row_id │        │ contact_id (CRM-minted)  │──┘ (dead id → survivor)
 │ source_shop      │──┤   │ match_pass, match_method  │        │ email_norm, phone_norm   │
 ├──────────────────┤  │   │ match_score, flagged      │        └────────────┬─────────────┘
 │ source_adoptions │──┘   └───────────────────────────┘                     │ 1:N
 └──────────────────┘   1 source row → at most 1 contact   ┌────────────────┼───────────────┬──────────────────┐
                                                           ▼                ▼               ▼                  ▼
                                                     interaction     consent_record   contact_identifier   review_queue
                                                   (things that       (opt-in/out      (every email/phone   (pass-4 suggestions)
                                                     happen)           per channel)     seen, per row)
 shelter_dog ◀── source_adoptions.shelter_dog_id          segment: criteria JSON ──reads──▶ audience_email / audience_sms views
`}</pre>
          <ul className="mt-4 list-disc space-y-1 pl-5 text-sm text-slate-700">
            <li>One contact has many interactions; one interaction belongs to exactly one contact.</li>
            <li>One contact has many source links; one source row resolves to at most one contact (unique constraint).</li>
            <li>Source tables never point at a contact directly. They are joined only through the link table, because the join is a decision and decisions get recorded.</li>
            <li>A source row that matched nothing becomes its own contact (pass 5), and we count how many.</li>
            <li>A dog belongs to a person: we model the household by its human, because the human is who pays, consents and receives messages.</li>
          </ul>
        </Card>

        <Card title="Raw sources (each with its own identifier and its own idea of who somebody is)">
          <Table head={["Table", "One row is", "Its own id", "Fields as they arrive"]}>
            {SOURCES.map((s) => (
              <tr key={s.t}>
                <Td className="font-mono text-xs">{s.t}</Td>
                <Td>{s.row}</Td>
                <Td className="font-mono text-xs">{s.id}</Td>
                <Td className="text-xs text-slate-600">{s.fields}</Td>
              </tr>
            ))}
          </Table>
        </Card>

        <Card title="Core and business tables">
          <Table head={["Table", "One row is", "Key", "Important fields"]}>
            {CORE.map((s) => (
              <tr key={s.t}>
                <Td className="font-mono text-xs">{s.t}</Td>
                <Td>{s.row}</Td>
                <Td className="font-mono text-xs">{s.key}</Td>
                <Td className="text-xs text-slate-600">{s.fields}</Td>
              </tr>
            ))}
          </Table>
        </Card>

        <Card title="Derived views (computed from the data, never typed in)">
          <Table head={["View", "What it computes"]}>
            {VIEWS.map((v) => (
              <tr key={v.v}>
                <Td className="font-mono text-xs">{v.v}</Td>
                <Td className="text-sm text-slate-700">{v.what}</Td>
              </tr>
            ))}
          </Table>
        </Card>

        <Card title="Why not just use the email as the key?">
          <p className="text-sm text-slate-700">
            The vet clinic never records an email. Some families in our data book with one email and buy with another. People change their
            email and the whole history would break. So the email is an attribute we use to <em>find</em> somebody; the name we call them by is
            contact_id, a number the CRM mints when the person first appears, that belongs to no source and never changes.
          </p>
        </Card>
      </div>
    </>
  );
}
