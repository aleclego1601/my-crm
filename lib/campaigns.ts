/**
 * Campaigns: who gets a message, through which channel, and what it says.
 * Pure helpers (tested) + the email sender. Only REACHABLE persons are ever recipients,
 * and each one only through the channel they consented to.
 */
import type { Dog, Person } from "./types";

export type Channel = "email" | "whatsapp_sms" | "social_ads";

export interface Recipient {
  person: Person;
  channel: Channel;
  address: string | null; // email, phone, or null for social ads
  firstName: string;
  dogName: string;
}

export interface Template {
  subject: string;
  body: string;
}

const SIGNATURE = "\n\nThe Barkwell team\nDog daycare · grooming · hotel";
const FOOTER = "\n\n—\nYou receive this because you agreed to hear from Barkwell. Reply \"unsubscribe\" and we will not write again.";

/** A ready-to-send text per segment, matching the segment's action. Placeholders: {first_name}, {dog_name}. */
export function defaultTemplate(segmentName: string | "journey"): Template {
  switch (segmentName) {
    case "Champions":
      return {
        subject: "Priority booking for {dog_name}: Christmas and summer dates",
        body: "Hi {first_name},\n\nThank you for trusting us with {dog_name} so often. Before we open the busiest dates to everyone, you can book them first: Christmas, Easter and summer hotel stays, and grooming the week before.\n\nJust reply with the dates you want and we will hold them for you." + SIGNATURE,
      };
    case "Loyals":
      return {
        subject: "{dog_name} would love a day at daycare",
        body: "Hi {first_name},\n\n{dog_name} is a regular at our grooming salon, so we already know each other. Did you know we also run a daycare (supervised play groups, 08:00 to 19:00) and a dog hotel for when you travel?\n\nReply to book a first daycare day and we will plan it around {dog_name}'s next grooming." + SIGNATURE,
      };
    case "At Risk":
      return {
        subject: "We miss {dog_name}",
        body: "Hi {first_name},\n\nIt has been a while since {dog_name}'s visit. We would love to see you both again, whether for a bath, a full groom or a day of play at daycare.\n\nReply with a day that suits you and we will find a slot." + SIGNATURE,
      };
    case "journey":
      return {
        subject: "How did {dog_name} enjoy the stay?",
        body: "Hi {first_name},\n\nThree weeks ago {dog_name} spent time with us for the first time. We hope you both enjoyed it! If you are planning the next trip or a busy week, reply and we will save {dog_name} a spot at daycare or the hotel." + SIGNATURE,
      };
    default:
      return { subject: "News from Barkwell for {dog_name}", body: "Hi {first_name},\n\n" + SIGNATURE };
  }
}

export function personalize(text: string, r: Pick<Recipient, "firstName" | "dogName">): string {
  return text.replaceAll("{first_name}", r.firstName).replaceAll("{dog_name}", r.dogName);
}

export const withFooter = (body: string) => body + FOOTER;

/** Turns reachable persons into recipients on their consented channel. Unreachable persons are dropped. */
export function toRecipients(persons: Person[], dogs: Dog[]): Recipient[] {
  return persons
    .filter((p) => p.is_reachable && !p.merged_into_person_id)
    .map((p) => {
      const channel: Channel = p.consent_channel === "whatsapp_sms" ? "whatsapp_sms" : p.consent_channel === "social_ads" ? "social_ads" : "email";
      const dog = dogs.find((d) => d.person_id === p.person_id && !d.merged_into_dog_id);
      return {
        person: p,
        channel,
        address: channel === "email" ? p.email_norm : channel === "whatsapp_sms" ? p.phone_norm : null,
        firstName: (p.full_name ?? "there").split(" ")[0],
        dogName: dog?.dog_name ?? "your dog",
      };
    });
}

/** Opens the user's mail app (Outlook, Mail…) with the message ready, recipients in BCC so nobody sees the others. */
export function mailtoLink(to: string[], subject: string, body: string, bcc = false): string {
  const q = new URLSearchParams();
  if (bcc && to.length) q.set("bcc", to.join(","));
  q.set("subject", subject);
  q.set("body", body);
  return `mailto:${bcc ? "" : to.join(",")}?${q.toString().replace(/\+/g, "%20")}`;
}

/** WhatsApp click-to-chat with the text pre-filled. */
export function whatsappLink(phoneE164: string, text: string): string {
  return `https://wa.me/${phoneE164.replace(/\D/g, "")}?text=${encodeURIComponent(text)}`;
}

/**
 * How emails are delivered:
 * - demo_log (default): nothing leaves the CRM; every message is recorded as "logged". Right for synthetic data.
 * - resend_test_inbox: RESEND_API_KEY and EMAIL_TEST_RECIPIENT are set. Each message is really sent through
 *   Resend, but ALWAYS to EMAIL_TEST_RECIPIENT (your own inbox), with the intended recipient in the subject.
 *   A public demo without login must never email arbitrary addresses.
 */
export function deliveryMode(): "demo_log" | "resend_test_inbox" {
  return process.env.RESEND_API_KEY && process.env.EMAIL_TEST_RECIPIENT ? "resend_test_inbox" : "demo_log";
}

export async function sendViaResend(intendedTo: string, subject: string, text: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: process.env.EMAIL_FROM || "Barkwell CRM <onboarding@resend.dev>",
      to: [process.env.EMAIL_TEST_RECIPIENT],
      subject: `[to ${intendedTo}] ${subject}`,
      text,
    }),
  });
  if (res.ok) return { ok: true };
  return { ok: false, error: `${res.status} ${(await res.text()).slice(0, 200)}` };
}
