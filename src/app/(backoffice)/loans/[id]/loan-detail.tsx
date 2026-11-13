"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useLanguage } from "@/components/language-provider";
import { formatDateBd, normalizeBengaliDigits, parseDateBd, toBengaliDigits } from "@/lib/formatters";
import type { TranslationKey } from "@/lib/i18n";
import { isoDate } from "@/lib/interest-calculator";
import { money } from "@/lib/money";
import type { getLoan } from "@/modules/loans/service";
import type { Jsonify } from "@/types/json";

type Loan = Jsonify<Awaited<ReturnType<typeof getLoan>>>;
const MODES = ["CASH", "BANK_TRANSFER", "CHEQUE", "MFS_BKASH", "MFS_NAGAD", "MFS_ROCKET"] as const;

export function LoanDetail({ loan: l, canDecide }: { loan: Loan; canDecide: boolean }) {
  const { t, locale, formatMoney } = useLanguage();
  const router = useRouter();
  const d = (s: string) => (locale === "bn" ? toBengaliDigits(s) : s);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [dateText, setDateText] = useState(() => formatDateBd(new Date()));
  const [mode, setMode] = useState<(typeof MODES)[number]>("CASH");
  const [ref, setRef] = useState("");
  const isFdr = l.loanType === "FDR_BACKED_LOAN";
  const principal = money(l.principalApproved);
  const [lppf, setLppf] = useState(isFdr ? "0.00" : principal.div(100).toDecimalPlaces(2).toFixed(2));
  const [formFee, setFormFee] = useState("0.00");
  const [idemKey] = useState(() => crypto.randomUUID());
  const [claimOpen, setClaimOpen] = useState(false);
  const [claim, setClaim] = useState({ reason: "DEATH" as "DEATH" | "DISABILITY", narration: "", pin: "" });

  const clean = (s: string) => normalizeBengaliDigits(s).replace(/[,\s৳]/g, "") || "0";
  const net = (() => {
    try {
      return principal.minus(money(clean(lppf))).minus(money(clean(formFee)));
    } catch {
      return null;
    }
  })();

  const call = async (path: string, body: unknown, ok: (out: Record<string, string>) => string) => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/loans/${l.id}/${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) {
        const key = `loanDesk.errors.${out.error ?? ""}` as TranslationKey;
        const msg = t(key);
        setError(msg === key ? (out.message ?? t("loanDesk.errors.generic")) : msg);
        return false;
      }
      setNotice(ok(out));
      router.refresh();
      return true;
    } catch {
      setError(t("loanDesk.errors.generic"));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const disburse = () => {
    let date: string;
    try {
      date = isoDate(parseDateBd(dateText));
    } catch {
      return setError(t("validation.invalidDate"));
    }
    void call("disburse", { disbursementDate: date, paymentMode: mode, chequeOrRefNo: ref.trim() || undefined, lppfAmount: clean(lppf), loanFormFee: clean(formFee), idempotencyKey: idemKey },
      (o) => t("loanDesk.disbursedOk", { no: o.voucherNumber ?? "", amount: formatMoney(o.net ?? "0") }));
  };

  const Info = ({ k, v }: { k: string; v: React.ReactNode }) => (
    <div><dt className="text-xs text-stone-500">{k}</dt><dd className="font-medium">{v}</dd></div>
  );
  const field = "mt-1 w-full rounded border border-stone-400 bg-white px-3 py-2";
  const open = ["ACTIVE", "OVERDUE", "DEFAULTER", "RESTRUCTURED"].includes(l.lifecycleStatus);

  return (
    <main className="mx-auto max-w-6xl space-y-4 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-blue-900">{l.accountNumber} · {t(`loanDesk.types.${l.loanType}` as TranslationKey)}</h1>
          <p className="text-sm"><Link href={`/members/${l.member.id}`} className="text-blue-800 underline">{d(l.member.memberNumber)} · {locale === "bn" ? l.member.fullNameBn : l.member.fullNameEn}</Link></p>
        </div>
        <div className="flex items-center gap-2">
          <span className="rounded bg-stone-100 px-3 py-1 text-sm font-semibold">{t(`status.${l.lifecycleStatus}` as TranslationKey)}</span>
          {l.lifecycleStatus === "DEFAULTER" && <Link href={`/loans/${l.id}/notice`} className="rounded-md bg-rose-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-rose-800">📄 {t("actions.printDefaulterNotice")}</Link>}
          {open && <Link href={`/collections/new?member=${encodeURIComponent(l.member.memberNumber)}`} className="rounded-md bg-emerald-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-emerald-700">{t("loanDesk.collect")}</Link>}
        </div>
      </div>
      {l.rejectionReason && <p className="rounded-md bg-rose-50 p-3 text-sm text-rose-800">{t("loanDesk.rejectedReason", { reason: l.rejectionReason })}</p>}
      {notice && <p role="status" className="rounded-md bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
      {error && <p role="alert" className="rounded-md bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}

      <dl className="grid grid-cols-2 gap-4 rounded-lg border border-stone-300 bg-white p-4 text-sm sm:grid-cols-4">
        <Info k={t("loanDesk.principal")} v={<span className="font-mono">{formatMoney(l.principalApproved)}</span>} />
        <Info k={t("loanDesk.outstanding")} v={<span className="font-mono">{formatMoney(l.principalOutstanding)}</span>} />
        <Info k={t("loanDesk.rate")} v={<span className="font-mono">{d(l.interestRate)}% · {t(`loanDesk.methods.${l.interestMethod}` as TranslationKey)}</span>} />
        <Info k={t("loanDesk.tenure")} v={<span className="font-mono">{d(String(l.tenureMonths))}</span>} />
        <Info k={t("loanDesk.emi")} v={<span className="font-mono">{formatMoney(l.monthlyInstallmentAmt)}</span>} />
        <Info k={t("loanDesk.totalInterest")} v={<span className="font-mono">{formatMoney(l.totalExpectedInterest)}</span>} />
        <Info k={t("loanDesk.applied")} v={<span className="font-mono">{formatDateBd(l.applicationDate, locale)}</span>} />
        <Info k={t("loanDesk.disbursed")} v={<span className="font-mono">{l.disbursementDate ? formatDateBd(l.disbursementDate, locale) : "—"}</span>} />
        <Info k={t("loanDesk.purpose")} v={l.purpose ?? "—"} />
        {(l.backedByFdr || l.backedByTermDeposit) && <Info k={t("loanDesk.backedBy")} v={<span className="font-mono">{l.backedByFdr?.accountNumber ?? l.backedByTermDeposit?.accountNumber}</span>} />}
        <Info k="LPPF" v={<span className="font-mono">{formatMoney(l.lppfContributionPaid)}</span>} />
        <Info k={t("loanDesk.missed")} v={<span className="font-mono">{d(String(l.consecutiveMissedCount))}</span>} />
      </dl>

      {l.guarantors.length > 0 && (
        <section className="rounded-lg border border-stone-300 bg-white p-4">
          <h2 className="mb-2 font-semibold">{t("loanDesk.guarantors")}</h2>
          <table className="w-full text-sm">
            <tbody>
              {l.guarantors.map((g) => (
                <tr key={g.id} className="border-t border-stone-100">
                  <td className="py-1">{g.relationship === "SELF" ? t("loanDesk.ownPledge") : `${g.guarantorMember?.memberNumber ?? ""} · ${g.guarantorName}`}</td>
                  <td className="text-right font-mono">{t("loanDesk.pledgeShare")}: {formatMoney(g.pledgedShareAmount)}</td>
                  <td className="text-right font-mono">{t("loanDesk.pledgeSavings")}: {formatMoney(g.pledgedSavingsAmt)}</td>
                  <td className="pl-3 text-right text-xs">{g.isLienActive ? <span className="text-amber-700">🔒 {t("loanDesk.lien")}</span> : g.releasedAt ? t("loanDesk.released") : t("loanDesk.pendingLien")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {canDecide && l.lifecycleStatus === "PENDING_APPROVAL" && (
        <section className="flex flex-wrap items-end gap-3 rounded-lg border border-blue-200 bg-blue-50 p-4">
          <button type="button" disabled={busy} onClick={() => void call("approve", { approve: true }, () => t("status.APPROVED"))} className="min-h-10 rounded-md bg-emerald-600 px-4 font-semibold text-white hover:bg-emerald-700 disabled:opacity-50">{t("loanDesk.approve")}</button>
          <label className="block flex-1 text-sm">{t("loanDesk.rejectReason")}<input value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} maxLength={500} className={field} /></label>
          <button type="button" disabled={busy || rejectReason.trim().length < 3} onClick={() => void call("approve", { approve: false, reason: rejectReason.trim() }, () => t("status.REJECTED"))} className="min-h-10 rounded-md border border-rose-300 px-4 font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50">{t("loanDesk.reject")}</button>
        </section>
      )}

      {canDecide && l.lifecycleStatus === "APPROVED" && (
        <section className="space-y-3 rounded-lg border border-emerald-200 bg-emerald-50/40 p-4">
          <h2 className="font-semibold">{t("loanDesk.disburseTitle")}</h2>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="block text-sm">{t("loanDesk.disbursementDate")} (DD-MM-YYYY)<input value={dateText} onChange={(e) => setDateText(e.target.value)} className={`${field} font-mono`} /></label>
            <label className="block text-sm">{t("loanDesk.lppf")}<input value={lppf} onChange={(e) => setLppf(e.target.value)} inputMode="decimal" className={`${field} text-right font-mono`} /></label>
            <label className="block text-sm">{t("loanDesk.formFee")}<input value={formFee} onChange={(e) => setFormFee(e.target.value)} inputMode="decimal" className={`${field} text-right font-mono`} /></label>
            <label className="block text-sm">{t("receipt.paymentMode")}
              <select value={mode} onChange={(e) => setMode(e.target.value as (typeof MODES)[number])} className={field}>{MODES.map((m) => <option key={m} value={m}>{t(`paymentModes.${m}` as TranslationKey)}</option>)}</select>
            </label>
            {mode !== "CASH" && <label className="block text-sm">{t("loanDesk.chequeRef")}<input value={ref} onChange={(e) => setRef(e.target.value)} maxLength={60} className={`${field} font-mono`} /></label>}
            <div className="text-sm"><span className="block text-stone-600">{t("loanDesk.netPayout")}</span><span className="mt-2 block font-mono text-lg font-bold text-rose-700">{net ? formatMoney(net) : "—"}</span></div>
          </div>
          <button type="button" disabled={busy || !net || net.lte(0)} onClick={disburse} className="min-h-11 rounded-md bg-rose-600 px-5 font-semibold text-white hover:bg-rose-700 disabled:opacity-50">{t("loanDesk.disburse")}</button>
        </section>
      )}

      {l.repaymentSchedule.length > 0 && (
        <section className="rounded-lg border border-stone-300 bg-white p-4">
          <h2 className="mb-2 font-semibold">{t("loanDesk.schedule")}</h2>
          <div className="max-h-96 overflow-auto">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-white text-left text-stone-600">
                <tr><th>{t("loanDesk.no")}</th><th>{t("loanDesk.dueDate")}</th><th className="text-right">{t("loanDesk.principalDue")}</th><th className="text-right">{t("loanDesk.interestDue")}</th><th className="text-right">{t("loanDesk.paid")}</th><th className="pl-3">{t("loanDesk.rowStatus")}</th></tr>
              </thead>
              <tbody>
                {l.repaymentSchedule.map((r) => (
                  <tr key={r.id} className={`border-t border-stone-100 ${r.status === "OVERDUE" ? "bg-red-50" : ""}`}>
                    <td>{d(String(r.installmentNo))}</td>
                    <td className="font-mono">{formatDateBd(r.dueDate, locale)}</td>
                    <td className="text-right font-mono">{formatMoney(r.principalDue, { symbol: false })}</td>
                    <td className="text-right font-mono">{formatMoney(r.interestDue, { symbol: false })}</td>
                    <td className="text-right font-mono">{formatMoney(money(r.principalPaid).plus(money(r.interestPaid)), { symbol: false })}</td>
                    <td className="pl-3">{t(`status.${r.status}` as TranslationKey)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {canDecide && open && !isFdr && (
        <section className="rounded-lg border border-stone-300 bg-white p-4">
          {!claimOpen ? (
            <button type="button" onClick={() => setClaimOpen(true)} className="text-sm text-rose-700 underline">{t("loanDesk.lppfClaim")}</button>
          ) : (
            <div className="space-y-3">
              <h2 className="font-semibold text-rose-700">{t("loanDesk.lppfClaim")}</h2>
              <div className="grid gap-3 sm:grid-cols-3">
                <label className="block text-sm">{t("loanDesk.lppfReason")}
                  <select value={claim.reason} onChange={(e) => setClaim({ ...claim, reason: e.target.value as "DEATH" | "DISABILITY" })} className={field}>
                    <option value="DEATH">{t("loanDesk.DEATH")}</option><option value="DISABILITY">{t("loanDesk.DISABILITY")}</option>
                  </select>
                </label>
                <label className="block text-sm sm:col-span-2">{t("loanDesk.lppfNarration")}<input value={claim.narration} onChange={(e) => setClaim({ ...claim, narration: e.target.value })} maxLength={500} className={field} /></label>
                <label className="block text-sm">{t("loanDesk.pin")}<input type="password" inputMode="numeric" autoComplete="off" maxLength={6} value={claim.pin} onChange={(e) => setClaim({ ...claim, pin: normalizeBengaliDigits(e.target.value).replace(/\D/g, "") })} className={`${field} font-mono tracking-[0.4em]`} /></label>
              </div>
              <div className="flex gap-2">
                <button type="button" onClick={() => setClaimOpen(false)} className="min-h-10 rounded-md border border-stone-300 px-4 text-sm">{t("actions.cancel")}</button>
                <button type="button" disabled={busy || claim.pin.length !== 6 || claim.narration.trim().length < 5}
                  onClick={() => void call("lppf-claim", { ...claim, narration: claim.narration.trim(), idempotencyKey: crypto.randomUUID() }, (o) => t("loanDesk.lppfDone", { amount: formatMoney(o.writtenOff ?? "0"), no: o.voucherNumber ?? "" })).then((ok) => ok && setClaimOpen(false))}
                  className="min-h-10 rounded-md bg-rose-600 px-4 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-50">{t("loanDesk.lppfConfirm")}</button>
              </div>
            </div>
          )}
        </section>
      )}
    </main>
  );
}
