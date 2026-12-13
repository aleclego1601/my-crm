"use client";
import { useState } from "react";
import { mailtoLink, personalize, whatsappLink, withFooter, type Channel } from "@/lib/campaigns";

export interface ComposerRecipient {
  personId: string;
  fullName: string;
  channel: Channel;
  address: string | null;
  firstName: string;
  dogName: string;
  service: string;
  usualService?: string;
  otherService?: string;
}

const CHANNEL_TEXT: Record<Channel, string> = {
  email: "Email",
  whatsapp_sms: "WhatsApp / SMS",
  social_ads: "Social ads",
};

/** Live preview of the message for each recipient, plus the Outlook and WhatsApp shortcuts. */
export function Composer({ subject: s0, body: b0, recipients }: { subject: string; body: string; recipients: ComposerRecipient[] }) {
  const [subject, setSubject] = useState(s0);
  const [body, setBody] = useState(b0);
  const [i, setI] = useState(0);
  // Next keeps visited pages alive (state included): when this page is reused for another
  // audience, the suggested text changes, so start again from the new template.
  const [shownFor, setShownFor] = useState(s0 + "\n" + b0);
  if (shownFor !== s0 + "\n" + b0) {
    setShownFor(s0 + "\n" + b0);
    setSubject(s0);
    setBody(b0);
    setI(0);
  }
  const sample = recipients[i] ?? { firstName: "Lucía", dogName: "Bruno", service: "a first visit", fullName: "Sample", personId: "", channel: "email", address: null };
  const emails = recipients.filter((r) => r.channel === "email" && r.address);
  const generic = { firstName: "there", dogName: "your dog", service: "a first visit" };

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <div className="space-y-3">
        <label className="block">
          <span className="label">Subject</span>
          <input name="subject" value={subject} onChange={(e) => setSubject(e.target.value)} className="input w-full" />
        </label>
        <label className="block">
          <span className="label">Message</span>
          <textarea name="body" value={body} onChange={(e) => setBody(e.target.value)} rows={12} className="input w-full font-sans" />
        </label>
        <p className="text-xs text-slate-500">
          Write <code>{"{first_name}"}</code>, <code>{"{dog_name}"}</code>, <code>{"{service}"}</code> (the service they asked about on the web),{" "}
          <code>{"{usual_service}"}</code> (the service line they already use) and <code>{"{other_service}"}</code> (the one they have not tried): each person gets their own. The unsubscribe line is added at the end
          automatically.
        </p>
      </div>
      <div>
        <div className="mb-2 flex items-center justify-between">
          <span className="label">Preview for</span>
          <select className="input" value={i} onChange={(e) => setI(Number(e.target.value))}>
            {recipients.map((r, k) => (
              <option key={r.personId} value={k}>{r.personId} · {r.fullName} ({CHANNEL_TEXT[r.channel]})</option>
            ))}
          </select>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-4 text-sm shadow-sm">
          <div className="border-b border-slate-100 pb-2 text-xs text-slate-500">
            To: {sample.address ?? "(ad audience, no address)"}<br />
            Subject: <strong className="text-slate-800">{personalize(subject, sample)}</strong>
          </div>
          <pre className="mt-2 whitespace-pre-wrap font-sans text-slate-800">{withFooter(personalize(body, sample))}</pre>
        </div>
        <div className="mt-3 flex flex-wrap gap-2 text-sm">
          {emails.length > 0 && (
            <a href={mailtoLink(emails.map((r) => r.address!), personalize(subject, generic), withFooter(personalize(body, generic)), true)} className="rounded-md bg-white px-3 py-1.5 font-medium text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50">
              ✉️ Open in Outlook / mail app ({emails.length} in BCC)
            </a>
          )}
          {sample.channel === "whatsapp_sms" && sample.address && (
            <a href={whatsappLink(sample.address, personalize(body, sample))} target="_blank" rel="noreferrer" className="rounded-md bg-white px-3 py-1.5 font-medium text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50">
              💬 Open WhatsApp for {sample.firstName}
            </a>
          )}
        </div>
        <p className="mt-2 text-xs text-slate-500">
          The Outlook button opens your own mail app with the recipients in BCC (nobody sees the others) and a generic greeting. To send personalised emails and keep a record per
          person, use <strong>Send from the CRM</strong> below.
        </p>
      </div>
    </div>
  );
}
