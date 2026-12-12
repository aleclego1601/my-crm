import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Suspense } from "react";
import Link from "next/link";
import { NavLink } from "@/components/NavLink";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Barkwell CRM · Dog daycare, grooming & hotel",
  description: "Single source of truth for a local dog daycare, grooming salon and dog hotel. All data is synthetic.",
};

// exactly five tabs
const NAV = [
  { href: "/", label: "Overview" },
  { href: "/contacts", label: "Contacts & Dogs" },
  { href: "/identity", label: "Identity & Sources" },
  { href: "/segments", label: "Segments & Activation" },
  { href: "/interactions", label: "Interactions" },
];

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="min-h-full font-sans">
        <header className="border-b border-slate-200 bg-white">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-8 gap-y-2 px-4 py-3 md:px-8">
            <div>
              <div className="text-lg font-bold text-slate-900">🐾 Barkwell CRM</div>
              <div className="text-xs text-slate-500">Dog daycare · grooming · hotel — Madrid</div>
            </div>
            <nav className="flex flex-wrap gap-1">
              {/* the active-tab highlight needs the URL, which only exists at request time */}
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
          </div>
        </header>
        <main className="mx-auto max-w-7xl px-4 py-6 md:px-8">{children}</main>
        <footer className="mx-auto max-w-7xl px-4 pb-8 text-xs text-slate-400 md:px-8">
          All people, dogs, emails and phone numbers are invented. No real person&apos;s data is stored here.
        </footer>
      </body>
    </html>
  );
}
