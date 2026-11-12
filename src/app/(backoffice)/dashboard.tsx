"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Bar, CartesianGrid, Cell, ComposedChart, Legend, Line, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useLanguage } from "@/components/language-provider";
import { formatDateBd, parseDateBd, toBengaliDigits } from "@/lib/formatters";
import type { TranslationKey } from "@/lib/i18n";
import { isoDate } from "@/lib/interest-calculator";
import type { DashboardAnalytics } from "@/modules/dashboard/service";

const HORIZONS = ["daily", "weekly", "monthly", "quarterly", "yearly"] as const;
const CODE_COLORS = ["#1E3A8A", "#059669", "#0891B2", "#7C3AED", "#E11D48", "#D97706", "#16A34A", "#2563EB", "#DB2777", "#65A30D", "#0D9488", "#9333EA", "#EA580C", "#4F46E5", "#78716C"];

export function Dashboard({ data, canSms }: { data: DashboardAnalytics; canSms: boolean }) {
  const { t, locale, formatMoney } = useLanguage();
  const router = useRouter();
  const [dateText, setDateText] = useState(formatDateBd(data.date));
  const [badDate, setBadDate] = useState(false);
  const [smsState, setSmsState] = useState<Record<string, string>>({});
  const k = data.kpiCards;
  const d = (v: string | number) => (locale === "bn" ? toBengaliDigits(String(v)) : String(v));
  const name = (r: { memberNameEn: string; memberNameBn: string }) => (locale === "bn" ? r.memberNameBn : r.memberNameEn);
  const go = (range: string, date = data.date) => router.push(`/?range=${range}&date=${date}`);

  const pickDate = () => {
    try {
      go(data.horizon, isoDate(parseDateBd(dateText)));
      setBadDate(false);
    } catch {
      setBadDate(true);
    }
  };

  const sendSms = async (kind: "LOAN" | "TERM_DEPOSIT", accountId: string) => {
    setSmsState((s) => ({ ...s, [accountId]: "…" }));
    try {
      const res = await fetch("/api/dashboard/defaulter-sms", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind, accountId }) });
      const body = (await res.json()) as { status?: string; message?: string };
      const label = !res.ok ? body.message ?? t("dashboard.smsFailed") : body.status === "SENT" ? t("dashboard.smsSent") : body.status === "DISABLED" ? t("dashboard.smsDisabled") : t("dashboard.smsFailed");
      setSmsState((s) => ({ ...s, [accountId]: label }));
    } catch {
      setSmsState((s) => ({ ...s, [accountId]: t("dashboard.smsFailed") }));
    }
  };

  const growth = (pct: string | null) =>
    pct === null ? <span className="text-stone-500">{t("dashboard.noPrior")}</span>
      : <span className={pct.startsWith("-") ? "text-rose-700" : "text-emerald-700"}>{pct.startsWith("-") ? "▼" : "▲"} {t("dashboard.vsPrior", { pct: d(pct) })}</span>;

  // Chart geometry only — amounts shown to the user always come from the Decimal strings.
  const series = data.timeSeries.map((p) => ({ label: locale === "bn" ? p.labelBn : p.labelEn, c: Number(p.collectionsBdt), o: Number(p.disbursementsAndWithdrawalsBdt), n: Number(p.netCashflowBdt) }));
  const donut = data.receiptCodeBreakdown.map((r) => ({ ...r, value: Number(r.amountBdt) }));
  const compact = (v: number) => {
    const a = Math.abs(v);
    const txt = a >= 1e7 ? `${(v / 1e7).toFixed(1)} Cr` : a >= 1e5 ? `${(v / 1e5).toFixed(1)} L` : a >= 1e3 ? `${(v / 1e3).toFixed(0)}K` : String(v);
    return d(txt);
  };

  return (
    <main className="mx-auto max-w-[1400px] space-y-5 p-4">
      {/* Row 1 — quick actions + horizon selector */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-semibold text-blue-900">{t("dashboard.title")}</h1>
        <nav className="flex flex-wrap gap-2">
          <Link href="/collections/new" className="min-h-10 rounded-md bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700">+ {t("actions.newReceipt")}</Link>
          <Link href="/vouchers/new" className="min-h-10 rounded-md border border-stone-400 px-3 py-2 text-sm hover:bg-stone-100">+ {t("actions.newVoucher")}</Link>
          <Link href="/members/new" className="min-h-10 rounded-md border border-stone-400 px-3 py-2 text-sm hover:bg-stone-100">+ {t("actions.enrollMember")}</Link>
          <Link href="/collections/scroll" className="min-h-10 rounded-md border border-stone-400 px-3 py-2 text-sm hover:bg-stone-100">🖨 {t("actions.printScroll")}</Link>
          <Link href="/accounting" className="min-h-10 rounded-md border border-stone-400 px-3 py-2 text-sm hover:bg-stone-100">📊 {t("finStatements.title")}</Link>
        </nav>
      </div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div role="tablist" className="flex flex-wrap gap-1 rounded-md bg-stone-100 p-1">
          {HORIZONS.map((h) => (
            <button key={h} role="tab" type="button" aria-selected={data.horizon === h} onClick={() => go(h)}
              className={`min-h-9 rounded px-3 text-sm ${data.horizon === h ? "bg-blue-900 text-white" : "text-stone-700 hover:bg-white"}`}>
              {t(`dashboard.horizons.${h}` as TranslationKey)}
            </button>
          ))}
        </div>
        <div className="flex items-end gap-2">
          <label className="text-sm">
            <span className="block text-stone-600">{t("scroll.date")} (DD-MM-YYYY)</span>
            <input value={dateText} onChange={(e) => setDateText(e.target.value)} onKeyDown={(e) => e.key === "Enter" && pickDate()} aria-invalid={badDate}
              className={`w-36 rounded border px-2 py-1.5 font-mono ${badDate ? "border-rose-500" : "border-stone-400"}`} />
          </label>
          <button type="button" onClick={pickDate} className="min-h-9 rounded-md border border-stone-400 px-3 text-sm hover:bg-stone-100">{t("dashboard.show")}</button>
        </div>
      </div>

      {/* Row 2 — 5 collection horizon KPIs + portfolio strip */}
      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Kpi title={t("dashboard.todayCollection")} value={formatMoney(k.todayCollectionBdt)} sub={t("dashboard.receiptCount", { count: d(k.todayReceiptCount) })} accent />
        <Kpi title={t("dashboard.weeklyCollection")} value={formatMoney(k.weeklyCollectionBdt)} sub={growth(k.weeklyGrowthPercent)} />
        <Kpi title={t("dashboard.monthlyCollection")} value={formatMoney(k.monthlyCollectionBdt)} sub={growth(k.monthlyGrowthPercent)} />
        <Kpi title={`${t("dashboard.quarterlyCollection")} · ${d(k.quarterLabel)}`} value={formatMoney(k.quarterlyCollectionBdt)} />
        <Kpi title={t("dashboard.yearlyCollection")} value={formatMoney(k.yearlyCollectionBdt)} sub={d(data.date.slice(0, 4))} />
      </section>
      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Kpi small title={t("dashboard.activeMembers")} value={d(k.activeMembersCount)} />
        <Kpi small title={t("dashboard.totalDeposits")} value={formatMoney(k.totalSavingsLiabilityBdt)} />
        <Kpi small title={t("dashboard.loanPortfolio")} value={formatMoney(k.totalLoanPortfolioBdt)} />
        <Kpi small title={`${t("dashboard.cashInHand")} (${d("1010")})`} value={formatMoney(k.cashInHandBdt)} sub={<>{t("dashboard.bankMfs")}: {formatMoney(k.cashAtBankAndMfsBdt)}</>} />
        <Kpi small title={t("dashboard.activeDefaulters")} value={d(k.activeDefaultersCount)} danger={k.activeDefaultersCount > 0} />
      </section>

      {/* Row 3 — charts */}
      <section className="grid gap-4 lg:grid-cols-[65fr_35fr]">
        <div className="rounded-lg border bg-white p-3">
          <h2 className="mb-2 text-sm font-semibold text-stone-700">{t("dashboard.collections")} · {t("dashboard.withdrawals")} · {t("dashboard.netCashflow")}</h2>
          <div className="h-80">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={series} margin={{ left: 8, right: 8, top: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e7e5e4" />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} interval="preserveStartEnd" />
                <YAxis tickFormatter={compact} tick={{ fontSize: 11 }} width={56} />
                <Tooltip formatter={(v) => formatMoney(String(v))} />
                <Legend />
                <Bar dataKey="c" name={t("dashboard.collections")} fill="#059669" />
                <Bar dataKey="o" name={t("dashboard.withdrawals")} fill="#E11D48" />
                <Line dataKey="n" name={t("dashboard.netCashflow")} stroke="#1E3A8A" strokeWidth={2} dot={false} type="monotone" />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </div>
        <div className="rounded-lg border bg-white p-3">
          <h2 className="text-sm font-semibold text-stone-700">{t("dashboard.breakdownByCode")}</h2>
          <p className="text-xs text-stone-500">{t("dashboard.periodSince", { date: formatDateBd(data.breakdownFrom, locale) })}</p>
          {donut.length === 0 ? <p className="py-10 text-center text-sm text-stone-500">{t("dashboard.noData")}</p> : (
            <>
              <div className="h-44">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={donut} dataKey="value" nameKey="rowCode" innerRadius="55%" outerRadius="90%" paddingAngle={1}>
                      {donut.map((r) => <Cell key={r.rowCode} fill={CODE_COLORS[Number(r.rowCode) - 1]} />)}
                    </Pie>
                    <Tooltip formatter={(v, _n, item) => [formatMoney(String(v)), `${d((item.payload as { rowCode: string }).rowCode)} ${locale === "bn" ? (item.payload as { labelBn: string }).labelBn : (item.payload as { labelEn: string }).labelEn}`]} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <ul className="max-h-48 space-y-1.5 overflow-y-auto pr-1 text-xs">
                {data.receiptCodeBreakdown.map((r) => (
                  <li key={r.rowCode}>
                    <div className="flex justify-between gap-2">
                      <span className="truncate"><span className="font-mono">{d(r.rowCode)}</span> {locale === "bn" ? r.labelBn : r.labelEn}</span>
                      <span className="whitespace-nowrap font-mono tabular-nums">{formatMoney(r.amountBdt)} · {d(r.percentage)}%</span>
                    </div>
                    <div className="h-1.5 rounded bg-stone-100"><div className="h-1.5 rounded" style={{ width: `${r.percentage}%`, background: CODE_COLORS[Number(r.rowCode) - 1] }} /></div>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      </section>

      {/* Row 4 — operational tables */}
      <section className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-lg border bg-white p-3">
          <h2 className="mb-2 text-sm font-semibold text-stone-700">{t("dashboard.recentReceipts")} · {formatDateBd(data.date, locale)}</h2>
          {data.recentReceipts.length === 0 ? <p className="py-6 text-center text-sm text-stone-500">{t("scroll.empty")}</p> : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-stone-500">
                  <tr><th className="py-1">{t("scroll.scrollNo")}</th><th>{t("dashboard.receiptNo")}</th><th>{t("dashboard.member")}</th><th className="text-right">{t("dashboard.amount")}</th><th /></tr>
                </thead>
                <tbody>
                  {data.recentReceipts.map((r) => (
                    <tr key={r.id} className={`border-t ${r.status === "REVERSED" ? "text-stone-400 line-through" : ""}`}>
                      <td className="py-1.5 font-mono">{d(r.scrollNumber)}</td>
                      <td className="font-mono">{d(r.receiptNumber)}</td>
                      <td className="max-w-44 truncate">{d(r.memberNumber)} · {name(r)}</td>
                      <td className="text-right font-mono tabular-nums">{formatMoney(r.totalAmount, { symbol: false })}</td>
                      <td className="whitespace-nowrap text-right no-underline">
                        <Link href={`/collections/receipts/${r.id}?print=1`} className="px-1 hover:underline" title={t("actions.print")}>🖨️</Link>
                        <Link href={`/collections/receipts/${r.id}`} className="px-1 hover:underline" title={t("actions.view")}>👁️</Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="rounded-lg border bg-white p-3">
          <h2 className="mb-2 text-sm font-semibold text-stone-700">{t("dashboard.defaulterWatchlist")}</h2>
          <h3 className="text-xs font-semibold uppercase text-rose-700">{t("dashboard.defaulters")}</h3>
          {data.urgentAlerts.defaulters.length === 0 ? <p className="py-2 text-sm text-stone-500">{t("dashboard.noData")}</p> : (
            <ul className="divide-y text-sm">
              {data.urgentAlerts.defaulters.map((a) => (
                <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                  <span className="min-w-0">
                    <span className="font-mono">{d(a.accountNumber)}</span> · {name(a)} <span className="text-xs text-stone-500">({d(a.memberNumber)})</span>
                    <span className="ml-2 rounded bg-rose-50 px-1.5 text-xs text-rose-700">{t("dashboard.missedMonths", { count: d(a.missedMonths) })}</span>
                  </span>
                  <span className="flex items-center gap-2 text-xs">
                    {smsState[a.id] && <span role="status" className="text-stone-600">{smsState[a.id]}</span>}
                    {canSms && <button type="button" disabled={smsState[a.id] === "…"} onClick={() => sendSms(a.kind, a.id)} className="rounded border border-stone-300 px-2 py-1 hover:bg-stone-100 disabled:opacity-50">📲 {t("actions.sendSms")}</button>}
                    {a.kind === "LOAN" && <Link href={`/loans/${a.id}/notice`} className="rounded border border-stone-300 px-2 py-1 hover:bg-stone-100">📄 {t("actions.printDefaulterNotice")}</Link>}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <h3 className="mt-3 text-xs font-semibold uppercase text-amber-700">{t("dashboard.maturingThisMonth")}</h3>
          {data.urgentAlerts.maturingAccountsThisMonth.length === 0 ? <p className="py-2 text-sm text-stone-500">{t("dashboard.noData")}</p> : (
            <ul className="divide-y text-sm">
              {data.urgentAlerts.maturingAccountsThisMonth.map((m) => (
                <li key={m.id} className="flex flex-wrap justify-between gap-2 py-1.5">
                  <span><span className="rounded bg-amber-50 px-1 text-xs text-amber-800">{m.kind}</span> <span className="font-mono">{d(m.accountNumber)}</span> · {name(m)}</span>
                  <span className="font-mono text-xs tabular-nums">{formatDateBd(m.maturityDate, locale)} · {formatMoney(m.amountBdt)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </main>
  );
}

function Kpi({ title, value, sub, accent, small, danger }: { title: string; value: string; sub?: React.ReactNode; accent?: boolean; small?: boolean; danger?: boolean }) {
  return (
    <div className={`rounded-lg border p-3 ${accent ? "border-emerald-300 bg-emerald-50" : "bg-white"}`}>
      <p className="text-xs font-medium text-stone-600">{title}</p>
      <p className={`font-mono font-semibold tabular-nums ${small ? "text-lg" : "text-xl"} ${danger ? "text-rose-700" : "text-blue-950"}`}>{value}</p>
      {sub && <p className="mt-0.5 text-xs">{sub}</p>}
    </div>
  );
}
