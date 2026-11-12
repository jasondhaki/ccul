"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { useLanguage } from "@/components/language-provider";
import type { PrintOrg } from "@/components/receipt-print";
import { CHART_OF_ACCOUNTS } from "@/lib/chart-of-accounts";
import { formatDateBd, parseDateBd } from "@/lib/formatters";
import type { TranslationKey } from "@/lib/i18n";
import { isoDate } from "@/lib/interest-calculator";
import type { LoadedStatement } from "@/modules/accounting/statements";

const STATEMENTS = ["cash-book", "bank-ledger", "gl-ledger", "journal", "receipts-payments", "income-expenditure", "trial-balance", "balance-sheet"] as const;

type Row = { code: string; nameEn: string; nameBn: string; amount: string };
const RANGED = new Set(["cash-book", "bank-ledger", "gl-ledger", "journal", "receipts-payments", "income-expenditure"]);
type LedgerData = Extract<LoadedStatement, { kind: "cash-book" }>["data"] | Extract<LoadedStatement, { kind: "gl-ledger" }>["data"];

export function Statements({ statement, org, canClose }: { statement: LoadedStatement; org: PrintOrg; canClose: boolean }) {
  const { t, locale, formatMoney, formatDate } = useLanguage();
  const router = useRouter();
  const { kind, data } = statement;
  const ranged = RANGED.has(kind);
  const toIso = "to" in data ? data.to : data.asOf;
  const [fromText, setFromText] = useState("from" in data ? formatDateBd(data.from) : formatDateBd(`${toIso.slice(0, 4)}-01-01`));
  const [toText, setToText] = useState(formatDateBd(toIso));
  const [accounts, setAccounts] = useState(kind === "gl-ledger" ? (data as Extract<LoadedStatement, { kind: "gl-ledger" }>["data"]).accountsParam : "service");
  const [bad, setBad] = useState(false);

  const go = (next: string, acc = accounts) => {
    try {
      const to = isoDate(parseDateBd(toText));
      // A fresh journal is a day book; other statements keep the chosen period.
      const from = next === "journal" && kind !== "journal" ? to : isoDate(parseDateBd(fromText));
      setBad(false);
      router.push(`/accounting?statement=${next}&from=${from}&to=${to}${next === "gl-ledger" ? `&accounts=${encodeURIComponent(acc)}` : ""}`);
    } catch {
      setBad(true);
    }
  };
  const name = (r: { nameEn: string; nameBn: string }) => (locale === "bn" ? r.nameBn : r.nameEn);
  const m = (v: string) => formatMoney(v, { symbol: false });
  const k = (key: string) => t(key as TranslationKey);
  const period = "from" in data ? `${formatDate(data.from)} — ${formatDate(data.to)}` : `${t("finStatements.asOf")} ${formatDate(data.asOf)}`;

  const Num = ({ v, b }: { v: string; b?: boolean }) => <td className={`px-2 py-1 text-right font-mono tabular-nums ${b ? "font-bold" : ""}`}>{v === "0.00" ? "" : m(v)}</td>;
  const Badge = ({ ok }: { ok: boolean }) => (
    <p role="status" className={`mt-3 rounded px-3 py-1 text-center text-sm font-semibold ${ok ? "bg-emerald-50 text-emerald-800" : "bg-rose-100 text-rose-800"}`}>
      {ok ? `✓ ${t("finStatements.balanced")}` : `✗ ${t("finStatements.notBalanced")}`}
    </p>
  );
  const HeadTable = ({ title, rows, total, totalLabel, extra }: { title: string; rows: Row[]; total: string; totalLabel: string; extra?: ReactNode }) => (
    <table className="w-full border-collapse text-[3.2mm]">
      <thead><tr className="border-b-2 border-stone-800"><th className="px-2 py-1 text-left" colSpan={2}>{title}</th><th className="px-2 py-1 text-right">{t("finStatements.cols.amount")}</th></tr></thead>
      <tbody>
        {rows.map((r) => <tr key={r.code} className="border-b border-stone-200"><td className="w-12 px-2 py-1 font-mono">{r.code}</td><td className="px-2 py-1">{name(r)}</td><Num v={r.amount} /></tr>)}
        {extra}
        <tr className="border-t-2 border-stone-800"><td colSpan={2} className="px-2 py-1 font-bold">{totalLabel}</td><Num v={total} b /></tr>
      </tbody>
    </table>
  );

  let body: ReactNode;
  if (kind === "journal") {
    const d = statement.data as Extract<LoadedStatement, { kind: "journal" }>["data"];
    body = (
      <>
        <table className="w-full border-collapse text-[2.9mm]">
          <thead><tr className="border-b-2 border-stone-800">
            {(["date", "voucher", "particulars", "debit", "credit"] as const).map((c) => <th key={c} className={`px-2 py-1 ${c === "debit" || c === "credit" ? "text-right" : "text-left"}`}>{t(`finStatements.cols.${c}`)}</th>)}
          </tr></thead>
          {d.entries.length === 0 && <tbody><tr><td colSpan={5} className="px-2 py-3 text-center text-stone-500">{t("finStatements.noEntries")}</td></tr></tbody>}
          {d.entries.map((e) => (
            <tbody key={e.entryNumber} className="break-inside-avoid border-b border-stone-300">
              <tr className="bg-stone-50">
                <td className="whitespace-nowrap px-2 pt-1 align-top">{formatDate(e.date)}</td>
                <td className="whitespace-nowrap px-2 pt-1 align-top font-mono">{e.entryNumber}</td>
                <td colSpan={3} className="px-2 pt-1 italic text-stone-700">{e.narration}</td>
              </tr>
              {e.lines.map((l, i) => (
                <tr key={i}>
                  <td colSpan={2} />
                  <td className={`px-2 ${l.credit !== "0.00" ? "pl-8" : ""}`}>{l.code} · {name(l)}{l.subAccountNo ? ` (${l.subAccountNo})` : ""}</td>
                  <Num v={l.debit} /><Num v={l.credit} />
                </tr>
              ))}
            </tbody>
          ))}
          <tbody><tr className="border-t-2 border-stone-800 font-bold"><td colSpan={3} className="px-2 py-1">{t("finStatements.total")} ({d.entryCount})</td><Num v={d.totalDebit} b /><Num v={d.totalCredit} b /></tr></tbody>
        </table>
        {d.truncated && <p role="alert" className="mt-2 text-sm text-amber-800">{t("finStatements.journalTruncated", { shown: d.entries.length, total: d.entryCount })}</p>}
      </>
    );
  } else if (kind === "cash-book" || kind === "bank-ledger" || kind === "gl-ledger") {
    const d = statement.data as LedgerData;
    body = (
      <>
        <p className="mb-2 text-[3mm] text-stone-600">{d.accounts.map((a) => `${a.code} · ${name(a)}`).join(" | ")}</p>
        <table className="w-full border-collapse text-[3mm]">
          <thead><tr className="border-b-2 border-stone-800">
            {(["date", "voucher", "particulars", "debit", "credit", "balance"] as const).map((c) => <th key={c} className={`px-2 py-1 ${["debit", "credit", "balance"].includes(c) ? "text-right" : "text-left"}`}>{t(`finStatements.cols.${c}`)}</th>)}
          </tr></thead>
          <tbody>
            <tr className="border-b border-stone-300 font-semibold"><td colSpan={5} className="px-2 py-1">{t("finStatements.opening")}</td><Num v={d.openingBalance} /></tr>
            {d.rows.length === 0 && <tr><td colSpan={6} className="px-2 py-3 text-center text-stone-500">{t("finStatements.noEntries")}</td></tr>}
            {d.rows.map((r, i) => (
              <tr key={i} className="border-b border-stone-200 break-inside-avoid">
                <td className="whitespace-nowrap px-2 py-1">{formatDate(r.date)}</td>
                <td className="whitespace-nowrap px-2 py-1 font-mono">{r.entryNumber}</td>
                <td className="px-2 py-1">{d.accounts.length > 1 ? `[${r.glAccountCode}] ` : ""}{r.narration}</td>
                <Num v={r.debit} /><Num v={r.credit} /><Num v={r.balance} />
              </tr>
            ))}
            <tr className="border-t-2 border-stone-800 font-bold"><td colSpan={3} className="px-2 py-1">{t("finStatements.total")} / {t("finStatements.closing")}</td><Num v={d.totalDebit} b /><Num v={d.totalCredit} b /><Num v={d.closingBalance} b /></tr>
          </tbody>
        </table>
      </>
    );
  } else if (kind === "receipts-payments") {
    const d = statement.data as Extract<LoadedStatement, { kind: "receipts-payments" }>["data"];
    const opening = <tr className="border-b border-stone-300 font-semibold"><td colSpan={2} className="px-2 py-1">{t("finStatements.openingCash")}</td><Num v={d.openingBalance} /></tr>;
    const closing = <tr className="border-b border-stone-300 font-semibold"><td colSpan={2} className="px-2 py-1">{t("finStatements.closingCash")}</td><Num v={d.closingBalance} /></tr>;
    body = (
      <>
        <div className="grid grid-cols-2 gap-4 print:gap-[4mm]">
          <HeadTable title={t("finStatements.receipts")} rows={d.receipts} total={d.grandTotal} totalLabel={t("finStatements.total")} extra={opening} />
          <HeadTable title={t("finStatements.payments")} rows={d.payments} total={d.grandTotal} totalLabel={t("finStatements.total")} extra={closing} />
        </div>
        <Badge ok={d.balanced} />
      </>
    );
  } else if (kind === "income-expenditure") {
    const d = statement.data as Extract<LoadedStatement, { kind: "income-expenditure" }>["data"];
    body = (
      <>
        <div className="grid grid-cols-2 gap-4 print:gap-[4mm]">
          <HeadTable title={t("finStatements.expenditure")} rows={d.expenditure} total={d.totalExpenditure} totalLabel={t("finStatements.totalExpenditure")} />
          <HeadTable title={t("finStatements.income")} rows={d.income} total={d.totalIncome} totalLabel={t("finStatements.totalIncome")} />
        </div>
        <p className={`mt-4 border-y-2 border-stone-800 px-2 py-2 text-right text-[3.6mm] font-bold ${d.netSurplus.startsWith("-") ? "text-rose-700" : "text-emerald-800"}`}>
          {t("finStatements.netSurplus")}: ৳ {m(d.netSurplus)}
        </p>
      </>
    );
  } else if (kind === "trial-balance") {
    const d = statement.data as Extract<LoadedStatement, { kind: "trial-balance" }>["data"];
    body = (
      <>
        <table className="w-full border-collapse text-[3.1mm]">
          <thead><tr className="border-b-2 border-stone-800">
            <th className="px-2 py-1 text-left">{t("finStatements.cols.code")}</th><th className="px-2 py-1 text-left">{t("finStatements.cols.head")}</th>
            <th className="px-2 py-1 text-right">{t("finStatements.cols.debit")}</th><th className="px-2 py-1 text-right">{t("finStatements.cols.credit")}</th>
          </tr></thead>
          <tbody>
            {d.rows.map((r) => <tr key={r.code} className="border-b border-stone-200"><td className="px-2 py-1 font-mono">{r.code}</td><td className="px-2 py-1">{name(r)}</td><Num v={r.debit} /><Num v={r.credit} /></tr>)}
            <tr className="border-t-2 border-stone-800"><td colSpan={2} className="px-2 py-1 font-bold">{t("finStatements.total")}</td><Num v={d.totalDebit} b /><Num v={d.totalCredit} b /></tr>
          </tbody>
        </table>
        <Badge ok={d.balanced} />
      </>
    );
  } else {
    const d = statement.data as Extract<LoadedStatement, { kind: "balance-sheet" }>["data"];
    const surplusRow = d.unclosedSurplus !== "0.00" && (
      <tr className="border-b border-stone-200 italic"><td className="px-2 py-1" /><td className="px-2 py-1">{t("finStatements.unclosedSurplus")}</td><Num v={d.unclosedSurplus} /></tr>
    );
    body = (
      <>
        <div className="grid grid-cols-2 gap-4 print:gap-[4mm]">
          <div className="space-y-4">
            <HeadTable title={t("finStatements.liabilities")} rows={d.liabilities} total={d.totalLiabilities} totalLabel={t("finStatements.totalLiabilities")} />
            <HeadTable title={t("finStatements.equity")} rows={d.equity} total={d.totalEquity} totalLabel={t("finStatements.totalEquity")} extra={surplusRow} />
            <p className="border-y-2 border-stone-800 px-2 py-1 text-right font-bold">{t("finStatements.totalLE")}: {m(d.totalLiabilitiesAndEquity)}</p>
          </div>
          <div className="space-y-4">
            <HeadTable title={t("finStatements.assets")} rows={d.assets} total={d.totalAssets} totalLabel={t("finStatements.totalAssets")} />
          </div>
        </div>
        <Badge ok={d.balanced} />
      </>
    );
  }

  return (
    <main className="flex flex-col items-center gap-4 p-4 print:block print:p-0">
      <style>{"@page { size: A4 portrait; margin: 12mm; } @media print { html, body { background: #fff !important; } }"}</style>
      <div className="w-[210mm] max-w-full space-y-3 print:hidden">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-xl font-semibold text-blue-900">{t("finStatements.title")}</h1>
          <div className="flex gap-2">
            {canClose && <Link href="/accounting/year-end-close" className="min-h-10 rounded-md border border-stone-400 px-3 py-2 text-sm hover:bg-stone-100">🔒 {t("finStatements.yearEndLink")}</Link>}
            <button type="button" onClick={() => window.print()} className="min-h-10 rounded-md bg-blue-900 px-4 text-sm font-medium text-white hover:bg-blue-800">🖨 {t("finStatements.print")}</button>
          </div>
        </div>
        <nav className="flex flex-wrap gap-1" aria-label={t("finStatements.title")}>
          {STATEMENTS.map((s) => (
            <button key={s} type="button" onClick={() => go(s)} aria-current={s === kind ? "page" : undefined}
              className={`min-h-9 rounded-md px-3 text-sm ${s === kind ? "bg-blue-900 text-white" : "border border-stone-300 hover:bg-stone-100"}`}>
              {k(`finStatements.tabs.${s}`)}
            </button>
          ))}
        </nav>
        <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); go(kind); }}>
          {ranged && (
            <label className="text-sm">{t("finStatements.from")}
              <input value={fromText} onChange={(e) => setFromText(e.target.value)} placeholder="DD-MM-YYYY" inputMode="numeric" className="ml-1 w-32 rounded border border-stone-400 px-2 py-1 font-mono" />
            </label>
          )}
          <label className="text-sm">{ranged ? t("finStatements.to") : t("finStatements.asOf")}
            <input value={toText} onChange={(e) => setToText(e.target.value)} placeholder="DD-MM-YYYY" inputMode="numeric" className="ml-1 w-32 rounded border border-stone-400 px-2 py-1 font-mono" />
          </label>
          {kind === "gl-ledger" && (
            <label className="text-sm">{t("finStatements.ledgerHead")}
              <select value={accounts} onChange={(e) => { setAccounts(e.target.value); go("gl-ledger", e.target.value); }} className="ml-1 max-w-72 rounded border border-stone-400 px-2 py-1">
                <option value="service">★ {t("finStatements.presets.service")}</option>
                <option value="penalty">★ {t("finStatements.presets.penalty")}</option>
                {CHART_OF_ACCOUNTS.map((h) => <option key={h.code} value={h.code}>{h.code} · {name(h)}</option>)}
              </select>
            </label>
          )}
          <button type="submit" className="min-h-9 rounded-md border border-stone-400 px-3 text-sm hover:bg-stone-100">{t("finStatements.show")}</button>
          {bad && <span role="alert" className="text-sm text-rose-700">{t("finStatements.yearEnd.badDate")}</span>}
        </form>
      </div>

      <section className="w-[210mm] max-w-full bg-white p-[12mm] text-black shadow-lg print:w-auto print:p-0 print:shadow-none">
        <header className="mb-[4mm] border-b-2 border-blue-900 pb-[2mm] text-center">
          <p className="text-[4.6mm] font-bold text-blue-900">{locale === "bn" ? org.nameBn : org.nameEn}</p>
          <p className="text-[3mm]">{org.addressBn} · {org.regNo}</p>
          <p className="mt-[1mm] text-[4mm] font-semibold">{k(`finStatements.titles.${kind}`)}</p>
          <p className="text-[3mm] text-stone-700">{period}</p>
        </header>
        {body}
      </section>
    </main>
  );
}
