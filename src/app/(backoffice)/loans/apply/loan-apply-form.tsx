"use client";

import Link from "next/link";
import { useState } from "react";
import { useLanguage } from "@/components/language-provider";
import { formatDateBd, normalizeBengaliDigits, toBengaliDigits } from "@/lib/formatters";
import type { TranslationKey } from "@/lib/i18n";
import { businessToday, generateLoanSchedule, makeHolidayChecker } from "@/lib/interest-calculator";
import { Decimal, money, sum } from "@/lib/money";
import type { getLoanMemberContext } from "@/modules/loans/service";

type Ctx = Awaited<ReturnType<typeof getLoanMemberContext>>;
type LoanType = "GENERAL_LOAN" | "MSS_BACKED_LOAN" | "FDR_BACKED_LOAN" | "EMERGENCY_LOAN";
const TYPES: LoanType[] = ["GENERAL_LOAN", "MSS_BACKED_LOAN", "FDR_BACKED_LOAN", "EMERGENCY_LOAN"];

interface GuarantorRow { key: string; no: string; ctx: Ctx | null; share: string; savings: string; relationship: string; error: string | null }

const clean = (s: string) => normalizeBengaliDigits(s).replace(/[,\s৳]/g, "");
const amt = (s: string): Decimal => (/^\d{1,13}(\.\d{1,2})?$/.test(clean(s)) ? money(clean(s)) : new Decimal(0));

async function fetchCtx(no: string): Promise<Ctx | null> {
  const res = await fetch(`/api/loans/member?no=${encodeURIComponent(clean(no))}`, { cache: "no-store" });
  return res.ok ? ((await res.json()) as Ctx) : null;
}

export function LoanApplyForm() {
  const { t, locale, formatMoney } = useLanguage();
  const d = (s: string) => (locale === "bn" ? toBengaliDigits(s) : s);
  const [borrowerNo, setBorrowerNo] = useState("");
  const [borrower, setBorrower] = useState<Ctx | null>(null);
  const [type, setType] = useState<LoanType>("GENERAL_LOAN");
  const [principal, setPrincipal] = useState("");
  const [rate, setRate] = useState("12.00");
  const [method, setMethod] = useState<"REDUCING_BALANCE" | "FLAT_RATE">("REDUCING_BALANCE");
  const [tenure, setTenure] = useState("12");
  const [purpose, setPurpose] = useState("");
  const [ownShare, setOwnShare] = useState("");
  const [ownSavings, setOwnSavings] = useState("");
  const [backing, setBacking] = useState("");
  const [guarantors, setGuarantors] = useState<GuarantorRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ id: string; accountNumber: string } | null>(null);

  const p = amt(principal);
  const n = Number(clean(tenure));
  const r = clean(rate);
  const covered = sum([amt(ownShare), amt(ownSavings), ...guarantors.flatMap((g) => [amt(g.share), amt(g.savings)])]);
  const short = p.minus(covered);
  const preview = (() => {
    if (p.lt(1000) || !Number.isInteger(n) || n < 1 || n > 120 || !/^\d{1,2}(\.\d{1,2})?$/.test(r)) return null;
    try {
      return generateLoanSchedule({ principal: p, annualRatePercent: r, installments: n, method, disbursementDate: businessToday(), isHoliday: makeHolidayChecker() });
    } catch {
      return null;
    }
  })();

  const loadBorrower = async () => {
    setError(null);
    setDone(null);
    const ctx = await fetchCtx(borrowerNo);
    setBorrower(ctx);
    setBacking("");
    if (!ctx) setError(t("terminal.memberNotFound"));
  };
  const updateG = (key: string, patch: Partial<GuarantorRow>) => setGuarantors((gs) => gs.map((g) => (g.key === key ? { ...g, ...patch } : g)));
  const loadGuarantor = async (g: GuarantorRow) => {
    const ctx = await fetchCtx(g.no);
    updateG(g.key, { ctx, error: ctx ? (ctx.member.id === borrower?.member.id ? t("loanDesk.errors.SELF_GUARANTOR") : null) : t("terminal.memberNotFound") });
  };

  const errText = (code?: string, message?: string) => {
    const key = `loanDesk.errors.${code ?? ""}` as TranslationKey;
    const msg = t(key);
    return msg === key ? (message ?? t("loanDesk.errors.generic")) : msg;
  };

  const submit = async () => {
    setError(null);
    if (!borrower) return setError(t("validation.required"));
    if (!preview) return setError(t("validation.invalidAmount"));
    if (purpose.trim().length < 3) return setError(`${t("loanDesk.purpose")}: ${t("validation.required")}`);
    setBusy(true);
    try {
      const body = {
        memberId: borrower.member.id, loanType: type, principal: p.toFixed(2), interestRate: r, interestMethod: method, tenureMonths: n, purpose: purpose.trim(),
        ...(type === "GENERAL_LOAN"
          ? {
              ownPledgeShare: amt(ownShare).toFixed(2), ownPledgeSavings: amt(ownSavings).toFixed(2),
              guarantors: guarantors.filter((g) => g.ctx).map((g) => ({ memberId: g.ctx!.member.id, pledgedShare: amt(g.share).toFixed(2), pledgedSavings: amt(g.savings).toFixed(2), relationship: g.relationship.trim() || undefined })),
            }
          : {}),
        ...(type === "MSS_BACKED_LOAN" ? { backedByTermDepositId: backing } : {}),
        ...(type === "FDR_BACKED_LOAN" ? { backedByFdrId: backing } : {}),
      };
      const res = await fetch("/api/loans/apply", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) return setError(errText(out.error, out.message));
      setDone({ id: out.id, accountNumber: out.accountNumber });
    } catch {
      setError(t("loanDesk.errors.generic"));
    } finally {
      setBusy(false);
    }
  };

  const field = "mt-1 w-full rounded border border-stone-400 bg-white px-3 py-2";
  const num = `${field} text-right font-mono tabular-nums`;
  const ratioNeed = p.mul("0.10");

  return (
    <main className="mx-auto max-w-5xl space-y-4 p-6">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold text-blue-900">{t("loanDesk.apply")}</h1>
        <Link href="/loans?tab=pending" className="text-sm text-blue-800 underline">{t("loanDesk.tabs.pending")}</Link>
      </div>

      <section className="space-y-4 rounded-lg border border-stone-300 bg-white p-5">
        <label className="block text-sm">
          {t("loanDesk.borrower")}
          <div className="mt-1 flex gap-2">
            <input value={borrowerNo} onChange={(e) => setBorrowerNo(e.target.value)} onKeyDown={(e) => e.key === "Enter" && void loadBorrower()} inputMode="numeric" placeholder="1042" className="w-full rounded border border-stone-400 px-3 py-2 font-mono" />
            <button type="button" onClick={() => void loadBorrower()} className="rounded-md border border-stone-400 px-4 text-sm hover:bg-stone-100">{t("actions.search")}</button>
          </div>
        </label>
        {borrower && (
          <div className="flex flex-wrap gap-x-6 gap-y-1 rounded-md bg-stone-50 p-3 text-sm">
            <span className="font-semibold">{borrower.member.memberNumber} · {locale === "bn" ? borrower.member.fullNameBn : borrower.member.fullNameEn}</span>
            <span>{t("terminal.share")}: <b className="font-mono">{formatMoney(borrower.share?.available ?? "0")}</b> {t("loanDesk.available").toLowerCase()}</span>
            <span>{t("terminal.savings")}: <b className="font-mono">{formatMoney(borrower.savings?.available ?? "0")}</b> {t("loanDesk.available").toLowerCase()}</span>
            {borrower.openLoans.length > 0 && <span className="text-amber-800">{t("loanDesk.openLoans")}: {borrower.openLoans.map((l) => `${l.accountNumber} (${t(`status.${l.lifecycleStatus}` as TranslationKey)})`).join(", ")}</span>}
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-3">
          <label className="block text-sm">
            {t("loanDesk.type")}
            <select value={type} onChange={(e) => { setType(e.target.value as LoanType); setBacking(""); }} className={field}>
              {TYPES.map((x) => <option key={x} value={x}>{t(`loanDesk.types.${x}` as TranslationKey)}</option>)}
            </select>
          </label>
          <label className="block text-sm">{t("loanDesk.principal")}<input value={principal} onChange={(e) => setPrincipal(e.target.value)} inputMode="decimal" placeholder="50000" className={num} /></label>
          <label className="block text-sm">{t("loanDesk.rate")}<input value={rate} onChange={(e) => setRate(e.target.value)} inputMode="decimal" className={num} /></label>
          <label className="block text-sm">{t("loanDesk.tenure")}<input value={tenure} onChange={(e) => setTenure(e.target.value)} inputMode="numeric" className={num} /></label>
          <label className="block text-sm">
            {t("loanDesk.method")}
            <select value={method} onChange={(e) => setMethod(e.target.value as typeof method)} className={field}>
              <option value="REDUCING_BALANCE">{t("loanDesk.methods.REDUCING_BALANCE")}</option>
              <option value="FLAT_RATE">{t("loanDesk.methods.FLAT_RATE")}</option>
            </select>
          </label>
          <label className="block text-sm">{t("loanDesk.purpose")}<input value={purpose} onChange={(e) => setPurpose(e.target.value)} maxLength={300} className={field} /></label>
        </div>

        {borrower && (type === "MSS_BACKED_LOAN" || type === "FDR_BACKED_LOAN") && (
          <label className="block text-sm">
            {t("loanDesk.backing")}
            <select value={backing} onChange={(e) => setBacking(e.target.value)} className={field}>
              <option value="">—</option>
              {type === "MSS_BACKED_LOAN"
                ? borrower.termDeposits.map((tdep) => <option key={tdep.id} value={tdep.id} disabled={!tdep.eligible}>{tdep.accountNumber} · {d(String(tdep.paidInstallments))} {t("schemes.installments").toLowerCase()} · {tdep.eligible ? `${t("loanDesk.maxLoan")} ${formatMoney(tdep.maxLoan)}` : t("loanDesk.notEligible")}</option>)
                : borrower.fdrs.map((f) => <option key={f.id} value={f.id}>{f.accountNumber} · {t("loanDesk.maxLoan")} {formatMoney(f.maxLoan)}</option>)}
            </select>
          </label>
        )}

        {type === "GENERAL_LOAN" && borrower && (
          <div className="space-y-3 rounded-md border border-stone-200 p-3">
            <p className="text-sm">
              {t("loanDesk.shareRatio")}: <b className="font-mono">{formatMoney(ratioNeed)}</b>
            </p>
            <div>
              <p className="text-sm font-semibold">{t("loanDesk.ownPledge")}</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block text-sm">{t("loanDesk.pledgeShare")} (≤ {formatMoney(borrower.share?.available ?? "0", { symbol: false })})<input value={ownShare} onChange={(e) => setOwnShare(e.target.value)} inputMode="decimal" className={num} /></label>
                <label className="block text-sm">{t("loanDesk.pledgeSavings")} (≤ {formatMoney(borrower.savings?.available ?? "0", { symbol: false })})<input value={ownSavings} onChange={(e) => setOwnSavings(e.target.value)} inputMode="decimal" className={num} /></label>
              </div>
            </div>
            <div className="space-y-2">
              <p className="text-sm font-semibold">{t("loanDesk.guarantors")}</p>
              {guarantors.map((g) => (
                <div key={g.key} className="grid items-end gap-2 rounded border border-stone-200 p-2 sm:grid-cols-[1fr_1fr_1fr_1fr_auto]">
                  <label className="block text-sm">
                    {t("loanDesk.guarantorNo")}
                    <input value={g.no} onChange={(e) => updateG(g.key, { no: e.target.value, ctx: null })} onBlur={() => g.no && !g.ctx && void loadGuarantor(g)} onKeyDown={(e) => e.key === "Enter" && void loadGuarantor(g)} inputMode="numeric" className={`${field} font-mono`} />
                  </label>
                  <label className="block text-sm">{t("loanDesk.pledgeShare")}{g.ctx && ` (≤ ${formatMoney(g.ctx.share?.available ?? "0", { symbol: false })})`}<input value={g.share} onChange={(e) => updateG(g.key, { share: e.target.value })} inputMode="decimal" className={num} /></label>
                  <label className="block text-sm">{t("loanDesk.pledgeSavings")}{g.ctx && ` (≤ ${formatMoney(g.ctx.savings?.available ?? "0", { symbol: false })})`}<input value={g.savings} onChange={(e) => updateG(g.key, { savings: e.target.value })} inputMode="decimal" className={num} /></label>
                  <label className="block text-sm">{t("loanDesk.relationship")}<input value={g.relationship} onChange={(e) => updateG(g.key, { relationship: e.target.value })} maxLength={60} className={field} /></label>
                  <button type="button" onClick={() => setGuarantors((gs) => gs.filter((x) => x.key !== g.key))} className="h-10 rounded border border-stone-300 px-3 text-sm">{t("loanDesk.remove")}</button>
                  <p className="text-xs sm:col-span-5">{g.ctx ? `${g.ctx.member.memberNumber} · ${locale === "bn" ? g.ctx.member.fullNameBn : g.ctx.member.fullNameEn}` : ""}{g.error && <span className="ml-2 text-rose-700">{g.error}</span>}</p>
                </div>
              ))}
              {guarantors.length < 5 && (
                <button type="button" onClick={() => setGuarantors((gs) => [...gs, { key: crypto.randomUUID(), no: "", ctx: null, share: "", savings: "", relationship: "", error: null }])} className="rounded-md border border-emerald-300 px-3 py-1.5 text-sm text-emerald-700 hover:bg-emerald-50">
                  {t("loanDesk.addGuarantor")}
                </button>
              )}
            </div>
            {p.gt(0) && (
              <div>
                <div className="flex justify-between text-sm"><span>{t("loanDesk.coverage")}: <b className="font-mono">{formatMoney(covered)}</b> / {formatMoney(p)}</span>
                  <span className={short.lte(0) ? "text-emerald-700" : "text-rose-700"}>{short.lte(0) ? t("loanDesk.coverageOk") : t("loanDesk.coverageShort", { amount: formatMoney(short) })}</span></div>
                <div className="mt-1 h-2 rounded bg-stone-200"><div className={`h-2 rounded ${short.lte(0) ? "bg-emerald-600" : "bg-amber-500"}`} style={{ width: `${Math.min(100, covered.div(p).mul(100).toNumber())}%` }} /></div>
              </div>
            )}
          </div>
        )}

        {preview && (
          <details className="rounded-md border border-stone-200 p-3 text-sm">
            <summary className="cursor-pointer">
              {t("loanDesk.schedulePreview")} — {t("loanDesk.emi")} <b className="font-mono">{formatMoney(preview.installmentAmount)}</b> · {t("loanDesk.totalInterest")} <b className="font-mono">{formatMoney(preview.totalInterest)}</b>
            </summary>
            <table className="mt-2 w-full">
              <thead className="text-left text-stone-600"><tr><th>{t("loanDesk.no")}</th><th>{t("loanDesk.dueDate")}</th><th className="text-right">{t("loanDesk.principalDue")}</th><th className="text-right">{t("loanDesk.interestDue")}</th></tr></thead>
              <tbody>
                {preview.rows.map((row) => (
                  <tr key={row.installmentNo} className="border-t border-stone-100">
                    <td>{d(String(row.installmentNo))}</td><td className="font-mono">{formatDateBd(row.dueDate, locale)}</td>
                    <td className="text-right font-mono">{formatMoney(row.principalDue, { symbol: false })}</td><td className="text-right font-mono">{formatMoney(row.interestDue, { symbol: false })}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        )}

        {error && <p role="alert" className="rounded-md bg-rose-50 p-2 text-sm text-rose-800">{error}</p>}
        {done && <p role="status" className="rounded-md bg-emerald-50 p-2 text-sm text-emerald-800">{t("loanDesk.submitted", { no: done.accountNumber })} <Link href={`/loans/${done.id}`} className="underline">{t("loanDesk.detail")}</Link></p>}
        <div className="flex justify-end">
          <button type="button" onClick={() => void submit()} disabled={busy || !borrower} className="min-h-11 rounded-md bg-blue-900 px-5 font-semibold text-white hover:bg-blue-800 disabled:opacity-50">{busy ? t("common.loading") : t("loanDesk.submit")}</button>
        </div>
      </section>
    </main>
  );
}
