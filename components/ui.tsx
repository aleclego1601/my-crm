import type { ButtonHTMLAttributes, ReactNode } from "react";

export function PageHeader({ title, subtitle, children }: { title: string; subtitle?: ReactNode; children?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-4">
      <div>
        <h1 className="text-2xl font-semibold text-slate-900">{title}</h1>
        {subtitle && <p className="mt-1 max-w-3xl text-sm text-slate-600">{subtitle}</p>}
      </div>
      {children}
    </div>
  );
}

export function Card({ title, children, className = "", actions }: { title?: ReactNode; children: ReactNode; className?: string; actions?: ReactNode }) {
  return (
    <section className={`rounded-lg border border-slate-200 bg-white p-5 shadow-sm ${className}`}>
      {(title || actions) && (
        <div className="mb-3 flex items-center justify-between gap-2">
          {title && <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">{title}</h2>}
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

export function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: ReactNode }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
      <div className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</div>
      <div className="mt-1 text-2xl font-semibold text-slate-900 tabular-nums">{value}</div>
      {hint && <div className="mt-1 text-xs text-slate-500">{hint}</div>}
    </div>
  );
}

const TONES = {
  green: "bg-emerald-50 text-emerald-700 ring-emerald-600/20",
  red: "bg-rose-50 text-rose-700 ring-rose-600/20",
  amber: "bg-amber-50 text-amber-800 ring-amber-600/20",
  blue: "bg-sky-50 text-sky-700 ring-sky-600/20",
  slate: "bg-slate-100 text-slate-700 ring-slate-500/20",
  violet: "bg-violet-50 text-violet-700 ring-violet-600/20",
} as const;

export function Badge({ children, tone = "slate" }: { children: ReactNode; tone?: keyof typeof TONES }) {
  return <span className={`inline-flex items-center whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${TONES[tone]}`}>{children}</span>;
}

const LIFECYCLE_TONE: Record<string, keyof typeof TONES> = { prospect: "violet", first_time: "blue", repeat: "green", lapsed: "amber" };
const LIFECYCLE_TEXT: Record<string, string> = { prospect: "Prospect", first_time: "First-time", repeat: "Repeat", lapsed: "Lapsed" };
export function LifecycleBadge({ stage }: { stage: string | null }) {
  if (!stage) return <Badge>—</Badge>;
  return <Badge tone={LIFECYCLE_TONE[stage] ?? "slate"}>{LIFECYCLE_TEXT[stage] ?? stage}</Badge>;
}

export function ReachBadge({ reachable }: { reachable: boolean }) {
  return reachable ? <Badge tone="green">Reachable</Badge> : <Badge tone="red">Not reachable</Badge>;
}

const METHOD_TONE: Record<string, keyof typeof TONES> = { exact_email: "green", exact_phone: "green", probable_name_dog: "amber", cross_check_review: "amber", new_person: "blue" };
export function MethodBadge({ method }: { method: string }) {
  return <Badge tone={METHOD_TONE[method] ?? "slate"}>{method}</Badge>;
}

const REVIEW_TONE: Record<string, keyof typeof TONES> = { auto_linked: "slate", needs_review: "amber", confirmed_match: "green", separated_cross_data: "violet" };
export function ReviewBadge({ status }: { status: string }) {
  return <Badge tone={REVIEW_TONE[status] ?? "slate"}>{status}</Badge>;
}

const STATUS_TONE: Record<string, keyof typeof TONES> = { completed: "green", scheduled: "blue", cancelled: "slate", no_show: "red" };
export function StatusBadge({ status }: { status: string }) {
  return <Badge tone={STATUS_TONE[status] ?? "slate"}>{status}</Badge>;
}

/** Message shown after an action (passed back in the URL as ?msg=). */
export function Flash({ msg }: { msg?: string | string[] }) {
  if (!msg || Array.isArray(msg)) return null;
  return <div className="mb-6 rounded-lg border border-sky-200 bg-sky-50 p-3 text-sm text-sky-900">{msg}</div>;
}

/** Only rendered when the site owner set ADMIN_PASSCODE: then every write needs it. */
export function PasscodeField() {
  if (!process.env.ADMIN_PASSCODE) return null;
  return <input name="passcode" type="password" required placeholder="Passcode" className="input w-28" />;
}

export function Button({ children, tone = "primary", ...rest }: { children: ReactNode; tone?: "primary" | "secondary" | "danger" } & ButtonHTMLAttributes<HTMLButtonElement>) {
  const cls = {
    primary: "bg-amber-600 text-white hover:bg-amber-700",
    secondary: "bg-white text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50",
    danger: "bg-white text-rose-700 ring-1 ring-inset ring-rose-300 hover:bg-rose-50",
  }[tone];
  return (
    <button {...rest} className={`rounded-md px-3 py-1.5 text-sm font-medium ${cls} ${rest.className ?? ""}`}>
      {children}
    </button>
  );
}

export function Table({ head, children, dense = false }: { head: ReactNode[]; children: ReactNode; dense?: boolean }) {
  return (
    <div className="overflow-x-auto">
      <table className="min-w-full text-left text-sm">
        <thead>
          <tr className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
            {head.map((h, i) => (
              <th key={i} className={`${dense ? "px-2 py-1.5" : "px-3 py-2"} font-medium`}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">{children}</tbody>
      </table>
    </div>
  );
}

export function Td({ children, className = "" }: { children?: ReactNode; className?: string }) {
  return <td className={`px-3 py-2 align-top ${className}`}>{children}</td>;
}

export function Bar({ value, max, tone = "bg-sky-500" }: { value: number; max: number; tone?: string }) {
  const w = max ? Math.max(2, Math.round((100 * value) / max)) : 0;
  return (
    <div className="h-2 w-full rounded bg-slate-100">
      <div className={`h-2 rounded ${tone}`} style={{ width: `${w}%` }} />
    </div>
  );
}

export function Loading({ label = "Loading live data…" }: { label?: string }) {
  return <div className="animate-pulse rounded-lg border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500">{label}</div>;
}

export function ErrorBox({ message }: { message: string }) {
  return (
    <div className="rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
      <strong>Could not load data.</strong> {message}
    </div>
  );
}
