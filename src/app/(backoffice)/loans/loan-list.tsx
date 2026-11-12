"use client";

import Link from "next/link";
import { useLanguage } from "@/components/language-provider";
import { toBengaliDigits } from "@/lib/formatters";
import type { TranslationKey } from "@/lib/i18n";

export type LoanTab = "pending" | "approved" | "active" | "overdue" | "closed";
const TABS: LoanTab[] = ["pending", "approved", "active", "overdue", "closed"];

interface Loan {
  id: string;
  accountNumber: string;
  loanType: string;
  lifecycleStatus: string;
  principalApproved: string;
  principalOutstanding: string;
  interestRate: string;
  tenureMonths: number;
  applicationDate: string;
  disbursementDate: string | null;
  consecutiveMissedCount: number;
  monthlyInstallmentAmt: string;
  member: { id: string; memberNumber: string; fullNameEn: string; fullNameBn: string };
}

const TONE: Record<string, string> = { DEFAULTER: "bg-red-100 text-red-900", OVERDUE: "bg-amber-100 text-amber-800", PENDING_APPROVAL: "bg-blue-100 text-blue-900", APPROVED: "bg-emerald-100 text-emerald-800" };

export function LoanList({ tab, loans, canApply }: { tab: LoanTab; loans: Loan[]; canApply: boolean }) {
  const { t, locale, formatMoney, formatDate } = useLanguage();
  const d = (s: string) => (locale === "bn" ? toBengaliDigits(s) : s);
  return (
    <main className="mx-auto max-w-7xl space-y-4 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-semibold text-blue-900">{t("loanDesk.title")}</h1>
        <div className="flex gap-2">
          <Link href="/leases" className="min-h-10 rounded-md border border-stone-300 px-4 py-2 text-sm hover:bg-stone-100">{t("leaseDesk.title")}</Link>
          {canApply && <Link href="/loans/apply" className="min-h-10 rounded-md bg-blue-900 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800">{t("loanDesk.apply")}</Link>}
        </div>
      </div>
      <nav className="flex flex-wrap gap-1 border-b border-stone-300" aria-label={t("loanDesk.status")}>
        {TABS.map((k) => (
          <Link key={k} href={`/loans?tab=${k}`} aria-current={k === tab ? "page" : undefined}
            className={`-mb-px rounded-t-md border px-3 py-2 text-sm ${k === tab ? "border-stone-300 border-b-white bg-white font-semibold text-blue-900" : "border-transparent text-stone-600 hover:text-blue-900"}`}>
            {t(`loanDesk.tabs.${k}` as TranslationKey)}
          </Link>
        ))}
      </nav>
      {loans.length === 0 ? (
        <p className="rounded-md bg-stone-50 p-4 text-stone-600">{t("common.noResults")}</p>
      ) : (
        <div className="overflow-x-auto rounded border border-stone-300">
          <table className="w-full text-sm">
            <thead className="bg-stone-100 text-left">
              <tr>
                <th className="px-3 py-2">{t("loanDesk.account")}</th>
                <th className="px-3">{t("loanDesk.member")}</th>
                <th className="px-3">{t("loanDesk.type")}</th>
                <th className="px-3 text-right">{t("loanDesk.principal")}</th>
                <th className="px-3 text-right">{t("loanDesk.outstanding")}</th>
                <th className="px-3 text-right">{t("loanDesk.emi")}</th>
                <th className="px-3">{tab === "pending" || tab === "approved" ? t("loanDesk.applied") : t("loanDesk.disbursed")}</th>
                <th className="px-3">{t("loanDesk.status")}</th>
              </tr>
            </thead>
            <tbody>
              {loans.map((l) => (
                <tr key={l.id} className="border-t border-stone-200 hover:bg-stone-50">
                  <td className="px-3 py-1.5 font-mono"><Link href={`/loans/${l.id}`} className="text-blue-800 underline">{l.accountNumber}</Link></td>
                  <td className="px-3">{d(l.member.memberNumber)} · {locale === "bn" ? l.member.fullNameBn : l.member.fullNameEn}</td>
                  <td className="px-3">{t(`loanDesk.types.${l.loanType}` as TranslationKey)}</td>
                  <td className="px-3 text-right font-mono tabular-nums">{formatMoney(l.principalApproved)}</td>
                  <td className="px-3 text-right font-mono tabular-nums">{formatMoney(l.principalOutstanding)}</td>
                  <td className="px-3 text-right font-mono tabular-nums">{formatMoney(l.monthlyInstallmentAmt)}</td>
                  <td className="px-3 font-mono">{formatDate(tab === "pending" || tab === "approved" || !l.disbursementDate ? l.applicationDate : l.disbursementDate)}</td>
                  <td className="px-3">
                    <span className={`rounded px-2 py-0.5 text-xs ${TONE[l.lifecycleStatus] ?? "bg-stone-100 text-stone-700"}`}>{t(`status.${l.lifecycleStatus}` as TranslationKey)}</span>
                    {l.consecutiveMissedCount > 0 && <span className="ml-1 text-xs text-red-800">({d(String(l.consecutiveMissedCount))})</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}
