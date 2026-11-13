"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useLanguage } from "@/components/language-provider";
import { formatDateBd, normalizeBengaliDigits, parseDateBd, toBengaliDigits } from "@/lib/formatters";
import type { TranslationKey } from "@/lib/i18n";
import { isoDate } from "@/lib/interest-calculator";
import type { getLease } from "@/modules/leases/service";
import type { Jsonify } from "@/types/json";

type Lease = Jsonify<Awaited<ReturnType<typeof getLease>>>;
const MODES = ["BANK_TRANSFER", "CHEQUE", "CASH", "MFS_BKASH", "MFS_NAGAD", "MFS_ROCKET"] as const;

export function LeaseDetail({ lease: l, canDecide }: { lease: Lease; canDecide: boolean }) {
  const { t, locale, formatMoney } = useLanguage();
  const router = useRouter();
  const d = (s: string) => (locale === "bn" ? toBengaliDigits(s) : s);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [dateText, setDateText] = useState(() => formatDateBd(new Date()));
  const [mode, setMode] = useState<(typeof MODES)[number]>("BANK_TRANSFER");
  const [ref, setRef] = useState("");
  const [idemKey] = useState(() => crypto.randomUUID());
  const [rep, setRep] = useState({ open: false, reason: "", pin: "" });

  const call = async (path: string, body: unknown, ok: (o: Record<string, string>) => string) => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/leases/${l.id}/${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) {
        const key = `leaseDesk.errors.${out.error ?? ""}` as TranslationKey;
        const msg = t(key);
        setError(msg === key ? (out.message ?? t("leaseDesk.errors.generic")) : msg);
        return;
      }
      setNotice(ok(out));
      router.refresh();
    } catch {
      setError(t("leaseDesk.errors.generic"));
    } finally {
      setBusy(false);
    }
  };

  const Info = ({ k, v }: { k: string; v: React.ReactNode }) => (<div><dt className="text-xs text-stone-500">{k}</dt><dd className="font-medium">{v}</dd></div>);
  const field = "mt-1 w-full rounded border border-stone-400 bg-white px-3 py-2";
  const owned = l.ownershipStatus === "SAMITI_OWNED";

  return (
    <main className="mx-auto max-w-6xl space-y-4 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-blue-900">{l.leaseNumber} · {l.assetName}</h1>
          <p className="text-sm"><Link href={`/members/${l.member.id}`} className="text-blue-800 underline">{d(l.member.memberNumber)} · {locale === "bn" ? l.member.fullNameBn : l.member.fullNameEn}</Link></p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded bg-stone-100 px-3 py-1 text-sm font-semibold">{t(`status.${l.lifecycleStatus}` as TranslationKey)}</span>
          <span className="rounded bg-blue-50 px-3 py-1 text-sm">{t(`leaseDesk.ownershipStatus.${l.ownershipStatus}` as TranslationKey)}</span>
          {owned && l.lifecycleStatus !== "REJECTED" && <Link href={`/collections/new?member=${encodeURIComponent(l.member.memberNumber)}`} className="rounded-md bg-emerald-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-emerald-700">{t("loanDesk.collect")}</Link>}
          {l.ownershipStatus === "TRANSFERRED_TO_MEMBER" && <Link href={`/leases/${l.id}/certificate`} className="rounded-md bg-blue-900 px-3 py-1.5 text-sm font-medium text-white">📜 {t("leaseDesk.certificate")}</Link>}
        </div>
      </div>
      {notice && <p role="status" className="rounded-md bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
      {error && <p role="alert" className="rounded-md bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}

      <dl className="grid grid-cols-2 gap-4 rounded-lg border border-stone-300 bg-white p-4 text-sm sm:grid-cols-4">
        <Info k={t("leaseDesk.category")} v={t(`leaseDesk.categories.${l.assetCategory}` as TranslationKey)} />
        <Info k={t("leaseDesk.serial")} v={<span className="font-mono">{l.serialOrChassisNo ?? "—"}</span>} />
        <Info k={t("leaseDesk.registration")} v={<span className="font-mono">{l.registrationNo ?? "—"}</span>} />
        <Info k={t("leaseDesk.vendor")} v={l.vendorName ?? "—"} />
        <Info k={t("leaseDesk.cost")} v={<span className="font-mono">{formatMoney(l.assetCost)}</span>} />
        <Info k={t("leaseDesk.down")} v={<span className="font-mono">{formatMoney(l.downPayment)} · {l.downPaymentReceived ? t("leaseDesk.received") : t("leaseDesk.pending")}</span>} />
        <Info k={t("leaseDesk.totalValue")} v={<span className="font-mono">{formatMoney(l.totalLeaseValue)}</span>} />
        <Info k={t("leaseDesk.outstanding")} v={<span className="font-mono">{formatMoney(l.outstandingBalance)}</span>} />
        <Info k={t("leaseDesk.rental")} v={<span className="font-mono">{formatMoney(l.rentalAmount)}</span>} />
        <Info k={t("leaseDesk.paidRentals")} v={<span className="font-mono">{d(`${l.paidRentalsCount}/${l.totalRentals}`)}</span>} />
        <Info k={t("leaseDesk.buyoutStatus")} v={<span className="font-mono">{formatMoney(l.buyoutResidualAmount)} · {l.buyoutReceived ? t("leaseDesk.received") : t("leaseDesk.pending")}</span>} />
      </dl>

      {canDecide && l.lifecycleStatus === "PENDING_APPROVAL" && (
        <section className="flex flex-wrap items-end gap-3 rounded-lg border border-blue-200 bg-blue-50 p-4">
          <button type="button" disabled={busy} onClick={() => void call("approve", { approve: true }, () => t("status.APPROVED"))} className="min-h-10 rounded-md bg-emerald-600 px-4 font-semibold text-white disabled:opacity-50">{t("leaseDesk.approve")}</button>
          <label className="block flex-1 text-sm">{t("leaseDesk.rejectReason")}<input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} className={field} /></label>
          <button type="button" disabled={busy || reason.trim().length < 3} onClick={() => void call("approve", { approve: false, reason: reason.trim() }, () => t("status.REJECTED"))} className="min-h-10 rounded-md border border-rose-300 px-4 font-semibold text-rose-700 disabled:opacity-50">{t("leaseDesk.reject")}</button>
        </section>
      )}

      {canDecide && l.lifecycleStatus === "APPROVED" && (
        <section className="space-y-3 rounded-lg border border-emerald-200 bg-emerald-50/40 p-4">
          <h2 className="font-semibold">{t("leaseDesk.disburseTitle")}</h2>
          {!l.downPaymentReceived && Number(l.downPayment) > 0 && <p className="rounded bg-amber-50 p-2 text-sm text-amber-800">{t("leaseDesk.collectDown")}</p>}
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="block text-sm">{t("leaseDesk.purchaseDate")} (DD-MM-YYYY)<input value={dateText} onChange={(e) => setDateText(e.target.value)} className={`${field} font-mono`} /></label>
            <label className="block text-sm">{t("receipt.paymentMode")}<select value={mode} onChange={(e) => setMode(e.target.value as (typeof MODES)[number])} className={field}>{MODES.map((m) => <option key={m} value={m}>{t(`paymentModes.${m}` as TranslationKey)}</option>)}</select></label>
            {mode !== "CASH" && <label className="block text-sm">{t("loanDesk.chequeRef")}<input value={ref} onChange={(e) => setRef(e.target.value)} maxLength={60} className={`${field} font-mono`} /></label>}
          </div>
          <button type="button" disabled={busy} onClick={() => {
            let date: string;
            try { date = isoDate(parseDateBd(dateText)); } catch { return setError(t("validation.invalidDate")); }
            void call("disburse", { disbursementDate: date, paymentMode: mode, chequeOrRefNo: ref.trim() || undefined, idempotencyKey: idemKey }, (o) => t("leaseDesk.disbursedOk", { no: o.voucherNumber ?? "", amount: formatMoney(o.amount ?? "0") }));
          }} className="min-h-11 rounded-md bg-rose-600 px-5 font-semibold text-white hover:bg-rose-700 disabled:opacity-50">{t("leaseDesk.payVendor")}</button>
        </section>
      )}

      {canDecide && l.lifecycleStatus === "SETTLED" && owned && (
        <section className="rounded-lg border border-emerald-200 bg-emerald-50/40 p-4">
          <button type="button" disabled={busy} onClick={() => void call("transfer", {}, () => t("leaseDesk.transferred"))} className="min-h-11 rounded-md bg-emerald-600 px-5 font-semibold text-white disabled:opacity-50">{t("leaseDesk.transfer")}</button>
        </section>
      )}

      {l.rentalSchedule.length > 0 && (
        <section className="rounded-lg border border-stone-300 bg-white p-4">
          <h2 className="mb-2 font-semibold">{t("leaseDesk.schedule")}</h2>
          <div className="max-h-96 overflow-auto">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-white text-left text-stone-600"><tr><th>#</th><th>{t("leaseDesk.dueDate")}</th><th className="text-right">{t("leaseDesk.principal")}</th><th className="text-right">{t("leaseDesk.profit")}</th><th className="text-right">{t("leaseDesk.total")}</th><th className="text-right">{t("leaseDesk.paid")}</th><th className="pl-3">{t("leaseDesk.status")}</th></tr></thead>
              <tbody>
                {l.rentalSchedule.map((r) => (
                  <tr key={r.id} className={`border-t border-stone-100 ${r.status === "OVERDUE" ? "bg-red-50" : ""}`}>
                    <td>{d(String(r.installmentNo))}</td><td className="font-mono">{formatDateBd(r.dueDate, locale)}</td>
                    <td className="text-right font-mono">{formatMoney(r.expectedPrincipal, { symbol: false })}</td><td className="text-right font-mono">{formatMoney(r.expectedProfit, { symbol: false })}</td>
                    <td className="text-right font-mono">{formatMoney(r.expectedTotal, { symbol: false })}</td><td className="text-right font-mono">{formatMoney(r.paidAmount, { symbol: false })}</td>
                    <td className="pl-3">{t(`status.${r.status}` as TranslationKey)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {canDecide && (l.lifecycleStatus === "DEFAULTER" || l.lifecycleStatus === "OVERDUE") && (
        <section className="rounded-lg border border-stone-300 bg-white p-4">
          {!rep.open ? (
            <button type="button" onClick={() => setRep({ ...rep, open: true })} className="text-sm text-rose-700 underline">{t("leaseDesk.repossess")}</button>
          ) : (
            <div className="grid gap-3 sm:grid-cols-[2fr_1fr_auto] sm:items-end">
              <label className="block text-sm">{t("leaseDesk.repossessReason")}<input value={rep.reason} onChange={(e) => setRep({ ...rep, reason: e.target.value })} maxLength={500} className={field} /></label>
              <label className="block text-sm">{t("leaseDesk.pin")}<input type="password" inputMode="numeric" autoComplete="off" maxLength={6} value={rep.pin} onChange={(e) => setRep({ ...rep, pin: normalizeBengaliDigits(e.target.value).replace(/\D/g, "") })} className={`${field} font-mono tracking-[0.4em]`} /></label>
              <button type="button" disabled={busy || rep.pin.length !== 6 || rep.reason.trim().length < 5} onClick={() => void call("repossess", { reason: rep.reason.trim(), pin: rep.pin }, () => t("leaseDesk.repossessed"))} className="min-h-10 rounded-md bg-rose-600 px-4 text-sm font-semibold text-white disabled:opacity-50">{t("leaseDesk.repossess")}</button>
            </div>
          )}
        </section>
      )}
    </main>
  );
}
