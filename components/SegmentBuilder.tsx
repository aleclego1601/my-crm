"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { previewSegment, saveSegment, deleteSegment, type Preview } from "@/app/segments/actions";
import {
  ACQ_SOURCES, LIFECYCLES, SERVICES, VALUE_CLUSTERS, describe, type Channel, type Criteria, type Service,
} from "@/lib/segments";

const LIFECYCLE_LABEL: Record<string, string> = { prospect: "Prospect", new_customer: "New customer", repeat: "Repeat", lapsed: "Lapsed" };
const SOURCE_LABEL: Record<string, string> = { bookings: "Online bookings", vet: "Vet clinic", shop: "Shop till", adoptions: "Adoption form" };

interface Props {
  id?: number;
  isPreset?: boolean;
  initialName?: string;
  initialDescription?: string;
  initialPlay?: string;
  initialChannel?: Channel;
  initialCriteria?: Criteria;
}

export function SegmentBuilder(props: Props) {
  const router = useRouter();
  const [channel, setChannel] = useState<Channel>(props.initialChannel ?? "email");
  const [c, setC] = useState<Criteria>(props.initialCriteria ?? {});
  const [name, setName] = useState(props.initialName ?? "");
  const [description, setDescription] = useState(props.initialDescription ?? "");
  const [play, setPlay] = useState(props.initialPlay ?? "");
  const [passcode, setPasscode] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [loading, startLoading] = useTransition();
  const [saving, startSaving] = useTransition();

  const criteriaJson = useMemo(() => JSON.stringify(c), [c]);

  // live count: re-run the rule every time a criterion changes
  useEffect(() => {
    const t = setTimeout(() => {
      startLoading(async () => setPreview(await previewSegment(channel, JSON.parse(criteriaJson))));
    }, 250);
    return () => clearTimeout(t);
  }, [channel, criteriaJson]);

  const toggle = (key: "lifecycle" | "valueClusters" | "acquisitionSource" | "usesServices" | "neverServices", v: string) =>
    setC((prev) => {
      const cur = new Set((prev[key] as string[] | undefined) ?? []);
      if (cur.has(v)) cur.delete(v);
      else cur.add(v);
      const next = { ...prev, [key]: [...cur] } as Criteria;
      if ((next[key] as string[]).length === 0) delete next[key];
      return next;
    });
  const setNum = (key: keyof Criteria, v: string) =>
    setC((prev) => {
      const next = { ...prev } as Record<string, unknown>;
      if (v === "") delete next[key];
      else next[key] = Number(v);
      return next as Criteria;
    });
  const setBool = (key: keyof Criteria, v: boolean) =>
    setC((prev) => {
      const next = { ...prev } as Record<string, unknown>;
      if (v) next[key] = true;
      else delete next[key];
      return next as Criteria;
    });

  const exportHref = `/api/segments/export?channel=${channel}&criteria=${encodeURIComponent(criteriaJson)}&name=${encodeURIComponent(name || "segment")}`;

  const save = (asNew: boolean) =>
    startSaving(async () => {
      setMessage(null);
      const res = await saveSegment({ id: asNew ? undefined : props.id, name, description, activationPlay: play, channel, criteria: c, passcode });
      if (res.error) setMessage(res.error);
      else {
        setMessage("Saved. Only the rule was stored: reopen it any time and the count is recomputed.");
        if (res.id && res.id !== props.id) router.push(`/segments/${res.id}`);
        else router.refresh();
      }
    });

  const remove = () =>
    startSaving(async () => {
      const res = await deleteSegment(props.id!, passcode);
      if (res.error) setMessage(res.error);
      else router.push("/segments");
    });

  const chip = (active: boolean) =>
    `rounded-full border px-3 py-1 text-xs font-medium ${active ? "border-amber-600 bg-amber-100 text-amber-900" : "border-slate-300 bg-white text-slate-600 hover:bg-slate-50"}`;
  const input = "w-24 rounded-md border border-slate-300 px-2 py-1 text-sm";

  return (
    <div className="grid gap-6 lg:grid-cols-5">
      <div className="space-y-5 lg:col-span-3">
        <section className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-500">Channel</h2>
          <div className="flex gap-2">
            {(["email", "sms"] as const).map((ch) => (
              <button key={ch} type="button" className={chip(channel === ch)} onClick={() => setChannel(ch)}>
                {ch === "email" ? "Email" : "SMS"}
              </button>
            ))}
          </div>
          <p className="mt-2 text-xs text-slate-500">
            🔒 Consent is not a criterion you can switch off. Every rule runs on the {channel === "sms" ? "audience_sms" : "audience_email"} view,
            which only contains people who granted {channel === "sms" ? "SMS" : "email"} consent and have a usable address.
          </p>
        </section>

        <section className="space-y-4 rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Who they are</h2>
          <Field label="Lifecycle stage">
            {LIFECYCLES.map((l) => (
              <button key={l} type="button" className={chip(!!c.lifecycle?.includes(l))} onClick={() => toggle("lifecycle", l)}>{LIFECYCLE_LABEL[l]}</button>
            ))}
          </Field>
          <Field label="Value cluster">
            {VALUE_CLUSTERS.map((l) => (
              <button key={l} type="button" className={chip(!!c.valueClusters?.includes(l))} onClick={() => toggle("valueClusters", l)}>{l}</button>
            ))}
          </Field>
          <Field label="First seen in">
            {ACQ_SOURCES.map((l) => (
              <button key={l} type="button" className={chip(!!c.acquisitionSource?.includes(l))} onClick={() => toggle("acquisitionSource", l)}>{SOURCE_LABEL[l]}</button>
            ))}
          </Field>
          <Field label="Shelter">
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!c.adoptionApplicant} onChange={(e) => setBool("adoptionApplicant", e.target.checked)} /> Applied to adopt</label>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!c.adopter} onChange={(e) => setBool("adopter", e.target.checked)} /> Adopted a dog</label>
          </Field>
        </section>

        <section className="space-y-4 rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">What they use</h2>
          <Field label="Has used">
            {SERVICES.map((s) => (
              <button key={s} type="button" className={chip(!!c.usesServices?.includes(s))} onClick={() => toggle("usesServices", s as Service)}>{s}</button>
            ))}
          </Field>
          <Field label="Has never used">
            {SERVICES.map((s) => (
              <button key={s} type="button" className={chip(!!c.neverServices?.includes(s))} onClick={() => toggle("neverServices", s as Service)}>{s}</button>
            ))}
          </Field>
        </section>

        <section className="space-y-3 rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Behaviour (derived attributes)</h2>
          <NumRow label="No interaction for at least (days)" value={c.minDaysSinceLast} onChange={(v) => setNum("minDaysSinceLast", v)} cls={input} />
          <NumRow label="Interacted within the last (days)" value={c.maxDaysSinceLast} onChange={(v) => setNum("maxDaysSinceLast", v)} cls={input} />
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="w-72 text-slate-700">First purchase between (days ago)</span>
            <input className={input} type="number" min={0} value={c.firstPurchaseMinDays ?? ""} onChange={(e) => setNum("firstPurchaseMinDays", e.target.value)} />
            <span>and</span>
            <input className={input} type="number" min={0} value={c.firstPurchaseMaxDays ?? ""} onChange={(e) => setNum("firstPurchaseMaxDays", e.target.value)} />
          </div>
          <NumRow label="At most N paid visits ever" value={c.maxPaidCount} onChange={(v) => setNum("maxPaidCount", v)} cls={input} />
          <NumRow label="Lifetime value at least (€)" value={c.minTotalValue} onChange={(v) => setNum("minTotalValue", v)} cls={input} />
          <NumRow label="Paid visits in last 12 months, at least" value={c.minFrequency12m} onChange={(v) => setNum("minFrequency12m", v)} cls={input} />
          <NumRow label="Top value decile (1 = top 10%)" value={c.topValueDecile} onChange={(v) => setNum("topValueDecile", v)} cls={input} />
          <NumRow label="Vaccination due within (days)" value={c.vetDueWithinDays} onChange={(v) => setNum("vetDueWithinDays", v)} cls={input} />
          <NumRow label="Email consent older than (days)" value={c.consentOlderThanDays} onChange={(v) => setNum("consentOlderThanDays", v)} cls={input} />
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input type="checkbox" checked={!!c.consentUnconfirmed} onChange={(e) => setBool("consentUnconfirmed", e.target.checked)} /> Email consent never confirmed (no double opt-in)
          </label>
        </section>
      </div>

      <div className="space-y-5 lg:col-span-2">
        <section className="sticky top-4 space-y-4 rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
          <div>
            <div className="text-xs font-medium uppercase tracking-wide text-slate-500">Live audience</div>
            <div className={`text-4xl font-semibold tabular-nums ${loading ? "text-slate-400" : "text-slate-900"}`}>{preview ? preview.count : "…"}</div>
            <div className="text-xs text-slate-500">contacts match right now · recomputed on every change</div>
            {preview?.error && <p className="mt-2 text-xs text-rose-700">{preview.error}</p>}
          </div>
          <ul className="list-disc space-y-1 pl-5 text-xs text-slate-600">
            {describe(channel, c).map((d) => <li key={d}>{d}</li>)}
          </ul>
          {preview && preview.sample.length > 0 && (
            <div>
              <div className="mb-1 text-xs font-medium uppercase text-slate-500">Top of the list (by value)</div>
              <ul className="divide-y divide-slate-100 text-sm">
                {preview.sample.map((s) => (
                  <li key={s.contact_id} className="flex justify-between py-1">
                    <Link className="hover:underline" href={`/contacts/${s.contact_id}`}>{s.full_name || `#${s.contact_id}`}</Link>
                    <span className="text-xs text-slate-500">{s.value_cluster}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <a href={exportHref} className="block rounded-md border border-slate-300 px-3 py-2 text-center text-sm font-medium hover:bg-slate-50">
            ⬇ Export CSV ({preview?.count ?? "…"} rows: id, first name, {channel === "sms" ? "phone" : "email"})
          </a>

          <div className="space-y-2 border-t border-slate-100 pt-4">
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Segment name" className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
            <textarea value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Who is this and why?" rows={2} className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
            <textarea value={play} onChange={(e) => setPlay(e.target.value)} placeholder="Activation play: what we do with them" rows={2} className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
            <input value={passcode} onChange={(e) => setPasscode(e.target.value)} placeholder="Passcode (only if the owner set one)" type="password" className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
            <div className="flex flex-wrap gap-2">
              {props.id && !props.isPreset && (
                <button type="button" disabled={saving} onClick={() => save(false)} className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50">Save changes</button>
              )}
              <button type="button" disabled={saving} onClick={() => save(true)} className="rounded-md bg-amber-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50">
                {props.id ? "Save as new segment" : "Save segment"}
              </button>
              {props.id && !props.isPreset && (
                <button type="button" disabled={saving} onClick={remove} className="rounded-md px-3 py-2 text-sm text-rose-700 hover:underline">Delete</button>
              )}
            </div>
            {message && <p className="text-xs text-slate-700">{message}</p>}
            <p className="text-xs text-slate-500">Saving stores the definition (criteria as JSON), never the list of people.</p>
          </div>
        </section>
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="mb-1.5 text-sm text-slate-700">{label}</div>
      <div className="flex flex-wrap gap-2">{children}</div>
    </div>
  );
}

function NumRow({ label, value, onChange, cls }: { label: string; value: number | undefined; onChange: (v: string) => void; cls: string }) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <span className="w-72 text-slate-700">{label}</span>
      <input className={cls} type="number" min={0} value={value ?? ""} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}
