import Link from "next/link";
import { T } from "@/components/t";
import type { TranslationKey } from "@/lib/i18n";

export const metadata = { title: "Savings, Schemes & FDR — CMCCUL" };

const CARDS: { href: string; title: TranslationKey; desc: TranslationKey }[] = [
  { href: "/savings/open-scheme?type=dps", title: "schemes.hubDps", desc: "schemes.hubDpsDesc" },
  { href: "/savings/open-scheme?type=cess", title: "schemes.hubCess", desc: "schemes.hubCessDesc" },
  { href: "/savings/open-fdr", title: "schemes.hubFdr", desc: "schemes.hubFdrDesc" },
  { href: "/savings/biannual-interest", title: "schemes.hubBiannual", desc: "schemes.hubBiannualDesc" },
];

export default function SavingsHub() {
  return (
    <main className="mx-auto max-w-4xl space-y-4 p-6">
      <h1 className="text-xl font-semibold text-blue-900"><T k="schemes.hubTitle" /></h1>
      <div className="grid gap-4 sm:grid-cols-2">
        {CARDS.map((c) => (
          <Link key={c.href} href={c.href} className="rounded-lg border border-stone-300 bg-white p-4 hover:border-blue-700 hover:shadow-sm">
            <p className="font-semibold text-blue-900"><T k={c.title} /></p>
            <p className="mt-1 text-sm text-stone-600"><T k={c.desc} /></p>
          </Link>
        ))}
      </div>
    </main>
  );
}
