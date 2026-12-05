import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Suspense } from "react";
import Link from "next/link";
import { NavLink } from "@/components/NavLink";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Barkwell CRM · Single customer view",
  description: "CRM for Barkwell Canine Care: boarding, grooming, vet clinic, shop and dog shelter. All data is synthetic.",
};

const NAV = [
  { href: "/", label: "Overview" },
  { href: "/contacts", label: "Contacts" },
  { href: "/segments", label: "Segments" },
  { href: "/activation", label: "Activation plan" },
  { href: "/identity", label: "Identity resolution" },
  { href: "/quality", label: "Data quality" },
  { href: "/shelter", label: "Shelter & adoptions" },
  { href: "/data-model", label: "Data model" },
];

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="min-h-full font-sans">
        <div className="flex min-h-screen flex-col md:flex-row">
          <aside className="border-b border-slate-200 bg-white md:w-60 md:shrink-0 md:border-b-0 md:border-r">
            <div className="px-5 py-5">
              <div className="text-lg font-bold text-slate-900">🐾 Barkwell CRM</div>
              <div className="text-xs text-slate-500">Canine Care · Madrid</div>
            </div>
            <nav className="flex gap-1 overflow-x-auto px-3 pb-3 md:block md:space-y-1 md:overflow-visible">
              {/* the active-link highlight needs the URL, which only exists at request time */}
              <Suspense
                fallback={NAV.map((n) => (
                  <Link key={n.href} href={n.href} className="block rounded-md px-3 py-2 text-sm font-medium text-slate-600">
                    {n.label}
                  </Link>
                ))}
              >
                {NAV.map((n) => (
                  <NavLink key={n.href} href={n.href}>
                    {n.label}
                  </NavLink>
                ))}
              </Suspense>
            </nav>
            <p className="hidden px-5 py-4 text-xs text-slate-400 md:block">
              All names, emails and phones are invented. No real person&apos;s data is stored here.
            </p>
          </aside>
          <main className="flex-1 px-4 py-6 md:px-8">{children}</main>
        </div>
      </body>
    </html>
  );
}
