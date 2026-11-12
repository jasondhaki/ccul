"use client";

import Link from "next/link";
import { useLanguage } from "@/components/language-provider";
import { toBengaliDigits } from "@/lib/formatters";
import type { TranslationKey } from "@/lib/i18n";

interface Lease {
  id: string;
  leaseNumber: string;
  assetName: string;
  assetCategory: string;
  assetCost: string;
  outstandingBalance: string;
  rentalAmount: string;
  paidRentalsCount: number;
  totalRentals: number;
  lifecycleStatus: string;
  ownershipStatus: string;
  member: { id: string; memberNumber: string; fullNameEn: string; fullNameBn: string };
}

export function LeaseList({ leases, canApply }: { leases: Lease[]; canApply: boolean }) {
  const { t, locale, formatMoney } = useLanguage();
  const d = (s: string) => (locale === "bn" ? toBengaliDigits(s) : s);
  return (
    <main className="mx-auto max-w-7xl space-y-4 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-semibold text-blue-900">{t("leaseDesk.title")}</h1>
        <div className="flex gap-2">
          <Link href="/loans" className="min-h-10 rounded-md border border-stone-300 px-4 py-2 text-sm hover:bg-stone-100">{t("loanDesk.title")}</Link>
          {canApply && <Link href="/leases/new" className="min-h-10 rounded-md bg-blue-900 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800">{t("leaseDesk.new")}</Link>}
        </div>
      </div>
      {leases.length === 0 ? (
        <p className="rounded-md bg-stone-50 p-4 text-stone-600">{t("common.noResults")}</p>
      ) : (
        <div className="overflow-x-auto rounded border border-stone-300">
          <table className="w-full text-sm">
            <thead className="bg-stone-100 text-left">
              <tr>
                <th className="px-3 py-2">{t("leaseDesk.lease")}</th>
                <th className="px-3">{t("leaseDesk.member")}</th>
                <th className="px-3">{t("leaseDesk.asset")}</th>
                <th className="px-3 text-right">{t("leaseDesk.cost")}</th>
                <th className="px-3 text-right">{t("leaseDesk.outstanding")}</th>
                <th className="px-3 text-right">{t("leaseDesk.paidRentals")}</th>
                <th className="px-3">{t("leaseDesk.status")}</th>
                <th className="px-3">{t("leaseDesk.ownership")}</th>
              </tr>
            </thead>
            <tbody>
              {leases.map((l) => (
                <tr key={l.id} className="border-t border-stone-200 hover:bg-stone-50">
                  <td className="px-3 py-1.5 font-mono"><Link href={`/leases/${l.id}`} className="text-blue-800 underline">{l.leaseNumber}</Link></td>
                  <td className="px-3">{d(l.member.memberNumber)} · {locale === "bn" ? l.member.fullNameBn : l.member.fullNameEn}</td>
                  <td className="px-3">{l.assetName} <span className="text-xs text-stone-500">({t(`leaseDesk.categories.${l.assetCategory}` as TranslationKey)})</span></td>
                  <td className="px-3 text-right font-mono tabular-nums">{formatMoney(l.assetCost)}</td>
                  <td className="px-3 text-right font-mono tabular-nums">{formatMoney(l.outstandingBalance)}</td>
                  <td className="px-3 text-right font-mono">{d(`${l.paidRentalsCount}/${l.totalRentals}`)}</td>
                  <td className="px-3">{t(`status.${l.lifecycleStatus}` as TranslationKey)}</td>
                  <td className="px-3">{t(`leaseDesk.ownershipStatus.${l.ownershipStatus}` as TranslationKey)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}
