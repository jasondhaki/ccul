"use client";

import Link from "next/link";
import type { MemberStatus } from "@prisma/client";
import { useLanguage } from "@/components/language-provider";
import { toBengaliDigits } from "@/lib/formatters";
import { cn } from "@/lib/utils";
import type { MemberBalances, MemberListRow } from "@/modules/members/queries";

const input = "rounded-md border border-stone-300 px-3 py-2 focus:border-blue-900 focus:outline-none focus:ring-2 focus:ring-blue-900/30";

export const STATUS_STYLE: Record<string, string> = {
  ACTIVE: "bg-emerald-100 text-emerald-800",
  DEFAULTER: "bg-red-100 text-red-800",
  SUSPENDED: "bg-amber-100 text-amber-800",
  BLACKLISTED: "bg-red-100 text-red-800",
};

export function MemberDirectory(props: {
  rows: MemberListRow[];
  balances: Record<string, MemberBalances>;
  total: number;
  page: number;
  pageSize: number;
  filters: { q: string; status: string; areaId: string };
  areas: { id: string; areaCode: string }[];
  statuses: MemberStatus[];
  canEnroll: boolean;
}) {
  const { t, locale, formatMoney } = useLanguage();
  const money = (v: string | undefined) => (!v || v === "0.00" ? "—" : formatMoney(v, { symbol: false }));
  const { rows, total, page, pageSize, filters } = props;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const d = (s: string | number) => (locale === "bn" ? toBengaliDigits(String(s)) : String(s));
  const href = (p: number) => `/members?${new URLSearchParams({ ...filters, page: String(p) }).toString()}`;

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-semibold text-blue-900">{t("member.directory")}</h1>
        {props.canEnroll && (
          <Link href="/members/new" className="inline-flex min-h-10 items-center rounded-md bg-blue-900 px-4 text-sm font-medium text-white hover:bg-blue-800">
            + {t("profile.newMember")}
          </Link>
        )}
      </div>

      <form method="get" className="flex flex-wrap gap-2">
        <input name="q" defaultValue={filters.q} autoFocus placeholder={t("directory.searchPlaceholder")} aria-label={t("actions.search")} className={cn(input, "min-w-72 flex-1")} />
        <select name="status" defaultValue={filters.status} aria-label={t("member.status")} className={input}>
          <option value="">{t("directory.allStatuses")}</option>
          {props.statuses.map((s) => <option key={s} value={s}>{t(`status.${s}`)}</option>)}
        </select>
        <select name="areaId" defaultValue={filters.areaId} aria-label={t("member.area")} className={input}>
          <option value="">{t("directory.allAreas")}</option>
          {props.areas.map((a) => <option key={a.id} value={a.id}>{a.areaCode}</option>)}
        </select>
        <button type="submit" className="min-h-10 rounded-md bg-blue-900 px-4 text-sm font-medium text-white hover:bg-blue-800">{t("actions.search")}</button>
      </form>

      <p className="text-sm text-stone-600">{t("directory.results", { count: total })}</p>

      <div className="overflow-x-auto rounded-lg border bg-white">
        <table className="w-full text-left text-sm">
          <thead className="bg-stone-100 text-stone-700">
            <tr>
              <th className="px-3 py-2 text-right">{t("member.memberNumber")}</th>
              <th className="px-3 py-2">{t("member.title")}</th>
              <th className="px-3 py-2">{t("member.passbookNumber")}</th>
              <th className="px-3 py-2">{t("member.mobileNumber")}</th>
              <th className="px-3 py-2">{t("member.churchName")}</th>
              <th className="px-3 py-2">{t("member.area")}</th>
              <th className="px-3 py-2 text-right">{t("directory.share")}</th>
              <th className="px-3 py-2 text-right">{t("directory.savings")}</th>
              <th className="px-3 py-2 text-right">{t("directory.deposits")}</th>
              <th className="px-3 py-2 text-right">{t("directory.loan")}</th>
              <th className="px-3 py-2">{t("member.status")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={11} className="px-3 py-6 text-center text-stone-500">{t("common.noResults")}</td></tr>}
            {rows.map((m) => (
              <tr key={m.id} className="border-t hover:bg-blue-50/50">
                <td className="px-3 py-2 text-right font-mono tabular-nums"><Link href={`/members/${m.id}`} className="text-blue-900 underline">{d(m.memberNumber)}</Link></td>
                <td className="px-3 py-2">
                  <Link href={`/members/${m.id}`} className="flex items-center gap-2">
                    {m.photoUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element -- authenticated private file
                      <img src={`/api/files/${m.photoUrl}`} alt="" className="h-9 w-7 rounded object-cover" />
                    ) : (
                      <span className="flex h-9 w-7 items-center justify-center rounded bg-stone-100 text-stone-400">👤</span>
                    )}
                    <span>
                      <span className="block font-medium">{m.fullNameEn}</span>
                      <span className="block text-xs text-stone-600" lang="bn">{m.fullNameBn}</span>
                    </span>
                  </Link>
                </td>
                <td className="px-3 py-2 font-mono">{m.passbookNumber ? d(m.passbookNumber) : "—"}</td>
                <td className="px-3 py-2 font-mono">{d(m.mobileNumber)}</td>
                <td className="px-3 py-2">{m.churchName}</td>
                <td className="px-3 py-2 font-mono">{m.area?.areaCode ?? "—"}</td>
                <td className="px-3 py-2 text-right font-mono tabular-nums">{money(props.balances[m.id]?.share)}</td>
                <td className="px-3 py-2 text-right font-mono tabular-nums">{money(props.balances[m.id]?.savings)}</td>
                <td className="px-3 py-2 text-right font-mono tabular-nums">{money(props.balances[m.id]?.deposits)}</td>
                <td className={cn("px-3 py-2 text-right font-mono tabular-nums", props.balances[m.id]?.loanOutstanding !== "0.00" && "text-rose-700")}>{money(props.balances[m.id]?.loanOutstanding)}</td>
                <td className="px-3 py-2"><span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", STATUS_STYLE[m.status] ?? "bg-stone-200 text-stone-700")}>{t(`status.${m.status}`)}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {pages > 1 && (
        <nav className="flex items-center justify-between text-sm">
          {page > 1 ? <Link href={href(page - 1)} className="underline">← {t("directory.prev")}</Link> : <span />}
          <span>{t("directory.page", { page, pages })}</span>
          {page < pages ? <Link href={href(page + 1)} className="underline">{t("directory.next")} →</Link> : <span />}
        </nav>
      )}
    </>
  );
}
