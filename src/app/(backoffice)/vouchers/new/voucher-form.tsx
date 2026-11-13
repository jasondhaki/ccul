"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useLanguage } from "@/components/language-provider";
import { CHART_OF_ACCOUNTS } from "@/lib/chart-of-accounts";
import { formatDateBd, normalizeBengaliDigits, parseDateBd } from "@/lib/formatters";
import type { TranslationKey } from "@/lib/i18n";
import { isoDate } from "@/lib/interest-calculator";
import { money } from "@/lib/money";
import { amountInWords } from "@/lib/number-to-words";
import type { VoucherMemberContext } from "@/modules/vouchers/service";

const TYPES = ["SAVINGS_WITHDRAWAL", "SHARE_REFUND", "TERM_MATURITY_PAYOUT", "FDR_ENCASHMENT", "OFFICE_EXPENSE", "BANK_CONTRA"] as const;
type VType = (typeof TYPES)[number];
const MEMBER_TYPES: readonly VType[] = ["SAVINGS_WITHDRAWAL", "SHARE_REFUND", "TERM_MATURITY_PAYOUT", "FDR_ENCASHMENT"];
const MODES = ["CASH", "BANK_TRANSFER", "CHEQUE", "MFS_BKASH", "MFS_NAGAD", "MFS_ROCKET"] as const;
const EXPENSE_HEADS = CHART_OF_ACCOUNTS.filter((a) => ["5040", "5050", "5060", "5070", "5080", "5090"].includes(a.code));

interface AccountChoice {
  id: string;
  label: string;
  fixedAmount: string | null; // computed payout (maturity / encashment)
  max: string | null;
  details: [string, string][];
  blocked: string | null;
}

export function VoucherForm() {
  const { t, locale, formatMoney } = useLanguage();
  const [type, setType] = useState<VType>("SAVINGS_WITHDRAWAL");
  const [memberNo, setMemberNo] = useState("");
  const [ctx, setCtx] = useState<VoucherMemberContext | null>(null);
  const [accountId, setAccountId] = useState("");
  const [amount, setAmount] = useState("");
  const [dateText, setDateText] = useState(() => formatDateBd(new Date()));
  const [mode, setMode] = useState<(typeof MODES)[number]>("CASH");
  const [ref, setRef] = useState("");
  const [payee, setPayee] = useState("");
  const [narration, setNarration] = useState("");
  const [expenseGl, setExpenseGl] = useState("5090");
  const [direction, setDirection] = useState<"CASH_TO_BANK" | "BANK_TO_CASH">("CASH_TO_BANK");
  const [idemKey, setIdemKey] = useState(() => crypto.randomUUID());
  const [sigOpen, setSigOpen] = useState(false);
  const [sigChecked, setSigChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  const memberType = MEMBER_TYPES.includes(type);
  const errorText = (code: string | undefined, fallback?: string) => {
    const key = `voucher.errors.${code ?? ""}` as TranslationKey;
    const msg = t(key);
    return msg === key ? (fallback ?? t("voucher.errors.generic")) : msg;
  };

  const choices: AccountChoice[] = !ctx
    ? []
    : type === "SAVINGS_WITHDRAWAL"
      ? ctx.savings.map((s) => ({ id: s.id, label: s.accountNumber, fixedAmount: null, max: s.maxWithdrawable, blocked: null, details: [[t("voucher.balance"), s.balance], [t("voucher.lien"), s.lien], [t("voucher.maxWithdrawable"), s.maxWithdrawable]] }))
      : type === "SHARE_REFUND"
        ? ctx.share ? [{ id: ctx.share.id, label: ctx.share.accountNumber, fixedAmount: null, max: ctx.share.balance, blocked: ctx.share.blocked, details: [[t("voucher.balance"), ctx.share.balance], [t("voucher.lien"), ctx.share.lien]] }] : []
        : (type === "TERM_MATURITY_PAYOUT" ? ctx.terms : ctx.fdrs).map((q) => ({
            id: q.id, label: q.accountNumber, fixedAmount: q.payout, max: null, blocked: q.blocked,
            details: [[t("voucher.principal"), q.principal], [t("voucher.interest"), q.interest], [t("voucher.fine"), q.fine], [t("voucher.payout"), q.payout]],
          }));
  const chosen = choices.find((c) => c.id === accountId) ?? null;

  const pickAccount = (id: string, list = choices) => {
    setAccountId(id);
    const c = list.find((x) => x.id === id);
    setAmount(c?.fixedAmount ?? "");
  };

  // Most members hold exactly one eligible account; pre-select it so the clerk isn't stopped by "required".
  const onlyChoice = choices.length === 1 ? choices[0]!.id : null;
  useEffect(() => {
    if (onlyChoice && !accountId) pickAccount(onlyChoice);
  }, [onlyChoice]); // eslint-disable-line react-hooks/exhaustive-deps -- run only when the lone account changes

  const lookup = async () => {
    setError(null);
    setCtx(null);
    setAccountId("");
    const no = normalizeBengaliDigits(memberNo).trim();
    if (!no) return;
    const res = await fetch(`/api/vouchers/member?no=${encodeURIComponent(no)}`, { cache: "no-store" });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) return setError(errorText(body.error));
    setCtx(body as VoucherMemberContext);
  };

  const validate = (): string | null => {
    if (memberType && !chosen) return `${t("voucher.account")}: ${t("validation.required")}`;
    if (chosen?.blocked) return t(`voucher.blockedReasons.${chosen.blocked}` as TranslationKey);
    const a = normalizeBengaliDigits(amount).replace(/[,\s৳]/g, "");
    if (!/^\d{1,13}(\.\d{1,2})?$/.test(a) || Number(a) === 0) return t("validation.invalidAmount");
    if (chosen?.max && money(a).gt(money(chosen.max))) return t("voucher.errors.INSUFFICIENT_BALANCE"); // catch it before the signature modal
    if (narration.trim().length < 3) return `${t("voucher.narration")}: ${t("validation.required")}`;
    if (type === "OFFICE_EXPENSE" && !payee.trim()) return `${t("voucher.payee")}: ${t("validation.required")}`;
    if (mode !== "CASH" && type !== "BANK_CONTRA" && !ref.trim()) return `${t("voucher.chequeRef")}: ${t("validation.required")}`;
    try {
      parseDateBd(dateText);
    } catch {
      return t("validation.invalidDate");
    }
    return null;
  };

  const submit = () => {
    setError(null);
    setSaved(null);
    const problem = validate();
    if (problem) return setError(problem);
    if (memberType) {
      setSigChecked(false);
      setSigOpen(true);
    } else void post(false);
  };

  const post = async (signatureVerified: boolean) => {
    setBusy(true);
    try {
      const res = await fetch("/api/vouchers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          idempotencyKey: idemKey,
          voucherType: type,
          voucherDate: isoDate(parseDateBd(dateText)),
          memberId: memberType ? ctx?.member.id : undefined,
          targetAccountId: memberType ? accountId : undefined,
          amount: normalizeBengaliDigits(amount).replace(/[,\s৳]/g, ""),
          paymentMode: type === "BANK_CONTRA" ? "CASH" : mode,
          chequeOrRefNo: ref.trim() || undefined,
          payeeName: payee.trim() || undefined,
          narration: narration.trim(),
          expenseGlCode: type === "OFFICE_EXPENSE" ? expenseGl : undefined,
          contraDirection: type === "BANK_CONTRA" ? direction : undefined,
          signatureVerified: memberType ? signatureVerified : undefined,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) return setError(errorText(body.error, body.message));
      setSigOpen(false);
      setSaved(t("voucher.saved", { no: body.voucherNumber }));
      setIdemKey(crypto.randomUUID());
      setAmount("");
      setNarration("");
      setPayee("");
      setRef("");
      setAccountId("");
      if (memberType) await lookup();
    } catch {
      setError(t("voucher.errors.generic"));
    } finally {
      setBusy(false);
    }
  };

  const words = (() => {
    const a = normalizeBengaliDigits(amount).replace(/[,\s৳]/g, "");
    return /^\d{1,13}(\.\d{1,2})?$/.test(a) ? amountInWords(a) : null;
  })();
  const field = "w-full rounded border border-stone-400 bg-white px-3 py-2";

  return (
    <main className="mx-auto max-w-3xl space-y-4 p-6">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold text-blue-900">{t("voucher.newTitle")}</h1>
        <Link href="/vouchers" className="text-sm text-blue-800 underline">{t("voucher.listTitle")}</Link>
      </div>

      <section className="space-y-4 rounded-lg border border-stone-300 bg-white p-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block text-sm">
            {t("voucher.type")}
            <select value={type} onChange={(e) => { setType(e.target.value as VType); setAccountId(""); setAmount(""); setError(null); }} className={`mt-1 ${field}`}>
              {TYPES.map((v) => <option key={v} value={v}>{t(`voucher.types.${v}` as TranslationKey)}</option>)}
            </select>
          </label>
          <label className="block text-sm">
            {t("voucher.date")} (DD-MM-YYYY)
            <input value={dateText} onChange={(e) => setDateText(e.target.value)} inputMode="numeric" className={`mt-1 font-mono ${field}`} />
          </label>
        </div>

        {memberType && (
          <div className="space-y-3 rounded-md border border-stone-200 p-3">
            <label className="block text-sm">
              {t("receipt.memberNo")}
              <div className="mt-1 flex gap-2">
                <input value={memberNo} onChange={(e) => setMemberNo(e.target.value)} onKeyDown={(e) => e.key === "Enter" && void lookup()} inputMode="numeric" className={`font-mono ${field}`} />
                <button type="button" onClick={() => void lookup()} className="rounded-md border border-stone-400 px-4 text-sm hover:bg-stone-100">{t("actions.search")}</button>
              </div>
            </label>
            {ctx && (
              <>
                <p className="font-semibold">{ctx.member.fullNameEn} <span className="font-normal" lang="bn">({ctx.member.fullNameBn})</span></p>
                {choices.length === 0 ? (
                  <p className="text-sm text-stone-600">{t("terminal.noOptions")}</p>
                ) : (
                  <div className="space-y-2" role="radiogroup" aria-label={t("voucher.account")}>
                    {choices.map((c) => (
                      <label key={c.id} className={`flex cursor-pointer flex-wrap items-center gap-x-4 gap-y-1 rounded border p-2 text-sm ${accountId === c.id ? "border-blue-700 bg-blue-50" : "border-stone-200"} ${c.blocked ? "opacity-70" : ""}`}>
                        <input type="radio" name="acct" checked={accountId === c.id} onChange={() => pickAccount(c.id)} />
                        <span className="font-mono font-semibold">{c.label}</span>
                        {c.details.map(([k, v]) => <span key={k} className="text-stone-600">{k}: <span className="font-mono text-stone-900">{formatMoney(v)}</span></span>)}
                        {c.blocked && <span className="rounded bg-amber-100 px-2 text-amber-800">{t("voucher.blocked")}: {t(`voucher.blockedReasons.${c.blocked}` as TranslationKey)}</span>}
                      </label>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {type === "OFFICE_EXPENSE" && (
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block text-sm">
              {t("voucher.expenseHead")}
              <select value={expenseGl} onChange={(e) => setExpenseGl(e.target.value)} className={`mt-1 ${field}`}>
                {EXPENSE_HEADS.map((a) => <option key={a.code} value={a.code}>{a.code} — {locale === "bn" ? a.nameBn : a.nameEn}</option>)}
              </select>
            </label>
            <label className="block text-sm">
              {t("voucher.payee")}
              <input value={payee} onChange={(e) => setPayee(e.target.value)} maxLength={120} className={`mt-1 ${field}`} />
            </label>
          </div>
        )}

        {type === "BANK_CONTRA" && (
          <fieldset className="space-y-1 text-sm">
            <legend>{t("voucher.direction")}</legend>
            {(["CASH_TO_BANK", "BANK_TO_CASH"] as const).map((dir) => (
              <label key={dir} className="flex items-center gap-2">
                <input type="radio" checked={direction === dir} onChange={() => setDirection(dir)} />
                {t(dir === "CASH_TO_BANK" ? "voucher.cashToBank" : "voucher.bankToCash")}
              </label>
            ))}
          </fieldset>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block text-sm">
            {t("voucher.amount")}
            <input value={amount} onChange={(e) => setAmount(e.target.value)} readOnly={!!chosen?.fixedAmount} inputMode="decimal" placeholder="0.00"
              className={`mt-1 text-right font-mono tabular-nums ${field} read-only:bg-stone-50`} />
            {chosen?.max && <span className="mt-1 block text-xs text-stone-600">{t("voucher.maxWithdrawable")}: {formatMoney(chosen.max)}</span>}
          </label>
          {type !== "BANK_CONTRA" && (
            <label className="block text-sm">
              {t("receipt.paymentMode")}
              <select value={mode} onChange={(e) => setMode(e.target.value as (typeof MODES)[number])} className={`mt-1 ${field}`}>
                {MODES.map((m) => <option key={m} value={m}>{t(`paymentModes.${m}` as TranslationKey)}</option>)}
              </select>
            </label>
          )}
        </div>
        {words && <p className="text-sm text-stone-700">{locale === "bn" ? words.bn : words.en}</p>}
        {mode !== "CASH" && type !== "BANK_CONTRA" && (
          <label className="block text-sm">
            {t("voucher.chequeRef")}
            <input value={ref} onChange={(e) => setRef(e.target.value)} maxLength={60} className={`mt-1 font-mono ${field}`} />
          </label>
        )}
        <label className="block text-sm">
          {t("voucher.narration")}
          <textarea value={narration} onChange={(e) => setNarration(e.target.value)} maxLength={500} rows={2} className={`mt-1 ${field}`} />
        </label>

        {error && <p role="alert" className="rounded-md bg-rose-50 p-2 text-sm text-rose-800">{error}</p>}
        {saved && <p role="status" className="rounded-md bg-emerald-50 p-2 text-sm text-emerald-800">{saved}</p>}
        <div className="flex justify-end">
          <button type="button" onClick={submit} disabled={busy} className="min-h-11 rounded-md bg-rose-600 px-5 font-semibold text-white hover:bg-rose-700 disabled:opacity-50">
            {memberType ? t("voucher.submit") : t("voucher.post")}
          </button>
        </div>
      </section>

      {sigOpen && ctx && (
        <div role="dialog" aria-modal="true" aria-labelledby="sig-title" className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-2xl space-y-4 rounded-lg bg-white p-5 shadow-xl">
            <h2 id="sig-title" className="text-lg font-semibold text-blue-900">{t("voucher.sigTitle")}</h2>
            <p className="text-sm">{ctx.member.memberNumber} · {ctx.member.fullNameEn} · <span className="font-mono font-semibold text-rose-700">{formatMoney(normalizeBengaliDigits(amount).replace(/[,\s৳]/g, "") || "0")}</span></p>
            <div className="flex flex-col gap-4 sm:flex-row">
              {ctx.member.photoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element -- authenticated private file
                <img src={`/api/files/${ctx.member.photoUrl}`} alt="" className="h-[180px] w-[140px] rounded border object-cover" />
              ) : (
                <div className="h-[180px] w-[140px] rounded border bg-stone-100" />
              )}
              <div className="flex-1">
                {ctx.member.signatureUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element -- authenticated private file
                  <img src={`/api/files/${ctx.member.signatureUrl}`} alt={t("terminal.specimenSignature")} className="h-[180px] w-full rounded border bg-white object-contain" />
                ) : (
                  <p className="flex h-[180px] items-center rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800">{t("voucher.sigNoImage")}</p>
                )}
              </div>
            </div>
            <label className="flex items-start gap-2 text-sm font-medium">
              <input type="checkbox" checked={sigChecked} onChange={(e) => setSigChecked(e.target.checked)} autoFocus className="mt-0.5 size-5" />
              {t("voucher.sigConfirm")}
            </label>
            {error && <p role="alert" className="rounded-md bg-rose-50 p-2 text-sm text-rose-800">{error}</p>}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setSigOpen(false)} className="min-h-10 rounded-md border border-stone-300 px-4 text-sm">{t("actions.cancel")}</button>
              <button type="button" onClick={() => void post(true)} disabled={!sigChecked || busy} className="min-h-10 rounded-md bg-rose-600 px-4 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-50">
                {t("voucher.post")}
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
