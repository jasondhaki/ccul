"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useLanguage } from "@/components/language-provider";
import { ReceiptPrint, type PrintableReceipt, type PrintLayout, type PrintOrg } from "@/components/receipt-print";
import { formatDateBd, normalizeBengaliDigits, parseDateBd, toBengaliDigits } from "@/lib/formatters";
import type { TranslationKey } from "@/lib/i18n";
import { isoDate } from "@/lib/interest-calculator";
import { Decimal, money, sum } from "@/lib/money";
import { amountInWords } from "@/lib/number-to-words";
import { RECEIPT_CODE_LIST, type ReceiptCode } from "@/lib/receipt-codes";
import type { TerminalContext, TerminalOption } from "@/modules/collections/queries";

const PAYMENT_MODES = ["CASH", "BANK_TRANSFER", "CHEQUE", "MFS_BKASH", "MFS_NAGAD", "MFS_ROCKET"] as const;
type Mode = (typeof PAYMENT_MODES)[number];
const QUICK_FILL_CODES: readonly ReceiptCode[] = ["02", "03", "05", "06", "08", "09", "13", "14"];
const LAYOUT_KEY = "cmccul.receiptLayout";

interface Row {
  key: string;
  code: ReceiptCode;
  option: number; // index into ctx.options[code]; -1 when the code has no options
  amount: string;
  note: string;
}

const uid = () => crypto.randomUUID();
const baseRows = (ctx: TerminalContext | null): Row[] =>
  RECEIPT_CODE_LIST.map((code) => ({ key: uid(), code, option: ctx && ctx.options[code].length ? 0 : -1, amount: "", note: "" }));
const parseAmount = (s: string): Decimal | null => {
  const v = normalizeBengaliDigits(s).replace(/[,\s৳]/g, "");
  if (v === "") return null;
  return /^\d{1,13}(\.\d{1,2})?$/.test(v) ? money(v) : null;
};
const todayText = () => formatDateBd(new Date());

/** A posted receipt opened for editing: saving reverses it and posts the corrected one atomically. */
export interface ReceiptCorrection {
  id: string;
  receiptNumber: string;
  memberNumber: string;
  dateText: string;
  mode: Mode;
  reference: string;
  lines: { rowCode: string; subTypeKey: string; targetId: string | null; amount: string; note: string }[];
}

/** Lay the original receipt's lines onto the 15 rows, adding split rows for a second account on one code. */
function prefillRows(ctx: TerminalContext, lines: ReceiptCorrection["lines"]): { rows: Row[]; missing: string[] } {
  const rows = baseRows(ctx);
  const missing: string[] = [];
  for (const l of lines) {
    const code = l.rowCode as ReceiptCode;
    const option = (ctx.options[code] ?? []).findIndex((o) => o.subTypeKey === l.subTypeKey && (o.targetId ?? null) === l.targetId);
    if (option < 0) {
      missing.push(`${l.rowCode} (${l.amount})`);
      continue;
    }
    const empty = rows.findIndex((r) => r.code === code && r.amount === "");
    if (empty >= 0) rows[empty] = { ...rows[empty]!, option, amount: l.amount, note: l.note };
    else rows.splice(rows.map((r) => r.code).lastIndexOf(code) + 1, 0, { key: uid(), code, option, amount: l.amount, note: l.note });
  }
  return { rows, missing };
}

export function ReceiptTerminal({ org, initialMemberNo, correction }: { org: PrintOrg & { nextReceiptNumber: number }; initialMemberNo: string; correction?: ReceiptCorrection }) {
  const { t, locale, formatMoney } = useLanguage();
  const bn = locale === "bn";
  const d = (s: string) => (bn ? toBengaliDigits(s) : s);

  const [memberNo, setMemberNo] = useState(initialMemberNo);
  const [ctx, setCtx] = useState<TerminalContext | null>(null);
  const [rows, setRows] = useState<Row[]>(() => baseRows(null));
  const [dateText, setDateText] = useState(() => correction?.dateText ?? todayText());
  const [mode, setMode] = useState<Mode>(correction?.mode ?? "CASH");
  const [reference, setReference] = useState(correction?.reference ?? "");
  const [fixReason, setFixReason] = useState("");
  const [fixPin, setFixPin] = useState("");
  const router = useRouter();
  const pendingFill = useRef(correction ?? null);
  const [idemKey, setIdemKey] = useState(uid);
  const [busy, setBusy] = useState<"lookup" | "save" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lastReceipt, setLastReceipt] = useState<(PrintableReceipt & { id: string }) | null>(null);
  const [printNonce, setPrintNonce] = useState(0);
  const [layout, setLayout] = useState<PrintLayout>("a5");
  const [nextNo, setNextNo] = useState(org.nextReceiptNumber);

  const memberRef = useRef<HTMLInputElement>(null);
  const amountRefs = useRef<(HTMLInputElement | null)[]>([]);
  const lookupSeq = useRef(0);
  // Keep lookup stable across EN/বাংলা toggles so switching language never refetches or resets rows.
  const tRef = useRef(t);
  tRef.current = t;

  useEffect(() => {
    try {
      const saved = localStorage.getItem(LAYOUT_KEY);
      if (saved === "a5" || saved === "thermal") setLayout(saved);
    } catch {
      /* storage unavailable: keep default */
    }
  }, []);
  const chooseLayout = (l: PrintLayout) => {
    setLayout(l);
    try {
      localStorage.setItem(LAYOUT_KEY, l);
    } catch {
      /* ignore */
    }
  };

  const optionOf = useCallback((r: Row): TerminalOption | null => (ctx && r.option >= 0 ? ctx.options[r.code][r.option] ?? null : null), [ctx]);
  const lines = useMemo(() => rows.map((r) => ({ r, amount: parseAmount(r.amount) })), [rows]);
  const invalidRows = lines.filter((l) => l.r.amount.trim() !== "" && l.amount === null).map((l) => l.r.key);
  const total = sum(lines.flatMap((l) => (l.amount ? [l.amount] : [])));
  const words = amountInWords(total);

  const focusAmount = (i: number) => {
    const el = amountRefs.current[Math.max(0, Math.min(i, rows.length - 1))];
    el?.focus();
    el?.select();
  };

  const lookup = useCallback(async (raw: string) => {
    const no = normalizeBengaliDigits(raw).trim();
    if (!no) return;
    const seq = ++lookupSeq.current;
    setBusy("lookup");
    setError(null);
    try {
      const res = await fetch(`/api/collections/member?no=${encodeURIComponent(no)}`, { cache: "no-store" });
      if (seq !== lookupSeq.current) return;
      if (!res.ok) {
        setCtx(null);
        setRows(baseRows(null));
        setError(tRef.current(res.status === 404 ? "terminal.memberNotFound" : "terminal.errors.generic"));
        return;
      }
      const data = (await res.json()) as TerminalContext;
      setCtx(data);
      setMemberNo(data.member.memberNumber);
      const fill = pendingFill.current;
      pendingFill.current = null;
      if (fill && data.member.memberNumber === fill.memberNumber) {
        const { rows: filled, missing } = prefillRows(data, fill.lines);
        setRows(filled);
        if (missing.length) setError(tRef.current("correction.missingLines", { codes: missing.join(", ") }));
      } else setRows(baseRows(data));
      requestAnimationFrame(() => amountRefs.current[0]?.focus());
    } finally {
      if (seq === lookupSeq.current) setBusy(null);
    }
  }, []);

  const initialLookupDone = useRef(false);
  useEffect(() => {
    if (initialLookupDone.current) return;
    initialLookupDone.current = true;
    if (initialMemberNo) void lookup(initialMemberNo);
    else memberRef.current?.focus();
  }, [initialMemberNo, lookup]);

  const clearForm = useCallback(() => {
    lookupSeq.current++;
    setCtx(null);
    setRows(baseRows(null));
    setMemberNo("");
    setReference("");
    setMode("CASH");
    setError(null);
    setIdemKey(uid());
    requestAnimationFrame(() => memberRef.current?.focus());
  }, []);

  /** F9: fill dues/fines on the quick-fill codes, adding split rows when several accounts have dues. */
  const quickFill = useCallback(() => {
    if (!ctx) return;
    setRows((prev) => {
      const out: Row[] = [];
      for (const code of RECEIPT_CODE_LIST) {
        const mine = prev.filter((r) => r.code === code);
        if (!QUICK_FILL_CODES.includes(code)) {
          out.push(...mine);
          continue;
        }
        const due = ctx.options[code].map((o, i) => ({ o, i })).filter(({ o }) => money(o.suggestedDue).gt(0));
        if (due.length === 0) out.push(...mine);
        else for (const { o, i } of due) out.push({ key: uid(), code, option: i, amount: o.suggestedDue, note: "" });
      }
      return out;
    });
  }, [ctx]);

  const split = (index: number) => {
    setRows((prev) => {
      const row = prev[index]!;
      const used = new Set(prev.filter((r) => r.code === row.code).map((r) => r.option));
      const count = ctx?.options[row.code].length ?? 0;
      const free = Array.from({ length: count }, (_, i) => i).find((i) => !used.has(i));
      const copy: Row = { key: uid(), code: row.code, option: free ?? row.option, amount: "", note: "" };
      const lastOfCode = prev.map((r) => r.code).lastIndexOf(row.code);
      return [...prev.slice(0, lastOfCode + 1), copy, ...prev.slice(lastOfCode + 1)];
    });
  };
  const removeRow = (index: number) => setRows((prev) => prev.filter((_, i) => i !== index));
  const updateRow = (index: number, patch: Partial<Row>) => setRows((prev) => prev.map((r, i) => (i === index ? { ...r, ...patch } : r)));

  const save = useCallback(async () => {
    if (busy || !ctx) return;
    setError(null);
    if (invalidRows.length) return setError(t("validation.invalidAmount"));
    const filled = lines.filter((l) => l.amount && l.amount.gt(0));
    if (filled.length === 0) return setError(t("terminal.nothingToSave"));
    if (filled.some((l) => !optionOf(l.r))) return setError(t("terminal.errors.TARGET_ACCOUNT_REQUIRED"));
    if (mode !== "CASH" && !reference.trim()) return setError(t("terminal.referenceRequired"));
    let receiptDate: string;
    try {
      receiptDate = isoDate(parseDateBd(dateText));
    } catch {
      return setError(t("validation.invalidDate"));
    }

    if (correction && fixReason.trim().length < 5) return setError(`${t("correction.reason")}: ${t("validation.required")}`);
    if (correction && fixPin.length !== 6) return setError(`${t("terminal.pin")}: ${t("validation.required")}`);

    setBusy("save");
    try {
      const receipt = {
          idempotencyKey: idemKey,
          memberId: ctx.member.id,
          receiptDate,
          paymentMode: mode,
          bankOrMfsReference: mode === "CASH" ? undefined : reference.trim(),
          expectedTotalAmount: total.toFixed(2),
          lineItems: filled.map(({ r, amount }) => {
            const o = optionOf(r)!;
            return {
              rowCode: r.code,
              subTypeKey: o.subTypeKey,
              targetSubAccountId: o.targetId ?? undefined,
              accountNumber: o.accountNumber ?? undefined,
              customNote: r.note.trim() || undefined,
              amount: amount!.toFixed(2),
            };
          }),
      };
      const res = await fetch(correction ? `/api/receipts/${correction.id}/correct` : "/api/receipts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(correction ? { reason: fixReason.trim(), pin: fixPin, receipt } : receipt),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        const code = typeof body.error === "string" ? body.error : "";
        const known = `terminal.errors.${code}` as TranslationKey;
        const msg = t(known);
        setError(msg === known ? (typeof body.message === "string" ? body.message : t("terminal.errors.generic")) : msg);
        return;
      }
      if (correction) {
        router.push(`/collections/receipts/${body.id}?print=1`);
        return;
      }
      setLastReceipt(body as PrintableReceipt & { id: string });
      setNextNo((n) => Math.max(n, Number(body.receiptNumber) + 1 || n));
      setPrintNonce((n) => n + 1);
      clearForm();
    } catch {
      setError(t("terminal.errors.generic"));
    } finally {
      setBusy(null);
    }
  }, [busy, ctx, invalidRows.length, lines, optionOf, mode, reference, dateText, idemKey, total, t, clearForm, correction, fixReason, fixPin, router]);

  // Print once the freshly saved receipt is in the DOM.
  useEffect(() => {
    if (!printNonce) return;
    const id = requestAnimationFrame(() => window.print());
    return () => cancelAnimationFrame(id);
  }, [printNonce]);

  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "F9") {
        e.preventDefault();
        quickFill();
      } else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        void save();
      } else if (e.key === "Escape" && !busy) {
        e.preventDefault();
        clearForm();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [quickFill, save, clearForm, busy]);

  const onAmountKey = (e: KeyboardEvent<HTMLInputElement>, i: number) => {
    if (e.ctrlKey || e.metaKey) return;
    if (e.key === "Enter" || e.key === "ArrowDown") {
      e.preventDefault();
      focusAmount(i + 1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (i === 0) memberRef.current?.focus();
      else focusAmount(i - 1);
    }
  };

  const optionLabel = (code: ReceiptCode, o: TerminalOption) => {
    const multiSub = new Set(ctx?.options[code].map((x) => x.subTypeKey)).size > 1;
    const sub = t(`receipt.subTypes.${o.subTypeKey}` as TranslationKey);
    if (!o.accountNumber) return sub;
    return multiSub ? `${o.accountNumber} · ${sub}` : o.accountNumber;
  };

  const m = ctx?.member;
  const blocked = m && (m.status === "CLOSED" || m.status === "DECEASED");

  return (
    <>
      <main className="mx-auto grid max-w-[1400px] gap-4 p-4 lg:grid-cols-[minmax(0,1fr)_340px] print:hidden">
        {/* ── Paper-mirror receipt ── */}
        <section className="rounded-lg border border-stone-300 bg-[#FFFDF9] p-4 shadow-sm" aria-label={t("receipt.title")}>
          <header className="border-b border-stone-300 pb-2 text-center">
            <p className="text-lg font-bold text-blue-900">{org.nameEn}</p>
            <p className="font-semibold text-blue-900" lang="bn">{org.nameBn}</p>
            <p className="text-sm text-stone-600" lang="bn">{org.addressBn}</p>
            <p className="text-sm text-stone-600">Phone: {d(org.phone)} · Reg No: {d(org.regNo)}, Amended: {d(org.amendedRegNo)}</p>
          </header>

          {correction && (
            <p role="status" className="mt-3 rounded-md border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900">
              ✏️ {t("correction.banner", { no: d(correction.receiptNumber) })}{" "}
              <Link href={`/collections/receipts/${correction.id}`} className="underline">{t("actions.cancel")}</Link>
            </p>
          )}

          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <span className="block text-sm text-stone-600">{t("receipt.receiptNo")}</span>
              <span className="block font-mono text-lg tabular-nums text-stone-500">{t("terminal.nextNumber", { no: d(String(nextNo)) })}</span>
            </div>
            <label className="block">
              <span className="block text-sm text-stone-600">{t("receipt.memberNo")}</span>
              <input
                ref={memberRef}
                value={memberNo}
                onChange={(e) => setMemberNo(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.ctrlKey) {
                    e.preventDefault();
                    void lookup(memberNo);
                  } else if (e.key === "ArrowDown" && ctx) {
                    e.preventDefault();
                    focusAmount(0);
                  }
                }}
                inputMode="numeric"
                autoComplete="off"
                placeholder="1042"
                aria-describedby="member-help"
                className="w-full rounded-md border border-stone-400 bg-white px-3 py-2 font-mono text-lg tabular-nums focus:outline-2 focus:outline-blue-700"
              />
              <span id="member-help" className="sr-only">{t("terminal.memberPrompt")}</span>
            </label>
            <label className="block">
              <span className="block text-sm text-stone-600">{t("terminal.receiptDate")} (DD-MM-YYYY)</span>
              <input
                value={dateText}
                onChange={(e) => setDateText(e.target.value)}
                inputMode="numeric"
                className="w-full rounded-md border border-stone-400 bg-white px-3 py-2 font-mono text-lg tabular-nums"
              />
            </label>
            <div>
              <span className="block text-sm text-stone-600">{t("receipt.name")}</span>
              <span className="block truncate pt-2 font-semibold">{m ? `${m.fullNameEn}` : busy === "lookup" ? t("common.loading") : "—"}</span>
              {m && <span className="block truncate text-sm" lang="bn">{m.fullNameBn}</span>}
            </div>
          </div>

          {!ctx && !error && <p className="mt-3 text-sm text-stone-600">{t("terminal.memberPrompt")}</p>}
          {blocked && <p role="alert" className="mt-3 rounded-md bg-red-50 p-2 text-sm text-red-800">{t("terminal.memberInactive", { status: t(`status.${m!.status}` as TranslationKey) })}</p>}

          <table className="mt-3 w-full table-fixed border-collapse text-base">
            <thead>
              <tr className="border-y-2 border-stone-400 text-left text-sm text-stone-700">
                <th className="w-[30%] py-1">{t("receipt.accountNo")}</th>
                <th className="w-12 text-center">{t("receipt.code")}</th>
                <th>{t("receipt.description")}</th>
                <th className="w-40 text-right">{t("receipt.taka")}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => {
                const opts = ctx?.options[r.code] ?? [];
                const siblings = rows.filter((x) => x.code === r.code).length;
                const firstOfCode = rows.findIndex((x) => x.code === r.code) === i;
                const bad = invalidRows.includes(r.key);
                return (
                  <tr key={r.key} className="border-b border-stone-200">
                    <td className="py-1 pr-2">
                      <div className="flex items-center gap-1">
                        <select
                          value={r.option}
                          onChange={(e) => updateRow(i, { option: Number(e.target.value) })}
                          disabled={!opts.length}
                          aria-label={`${t("receipt.accountNo")} ${r.code}`}
                          tabIndex={-1}
                          className="min-w-0 flex-1 rounded border border-stone-300 bg-white px-1 py-1 font-mono text-sm disabled:bg-stone-50 disabled:text-stone-400"
                        >
                          {opts.length === 0 && <option value={-1}>{t("terminal.noOptions")}</option>}
                          {opts.map((o, k) => (
                            <option key={k} value={k}>{optionLabel(r.code, o)}</option>
                          ))}
                        </select>
                        {firstOfCode && opts.length > 1 && (
                          <button type="button" tabIndex={-1} onClick={() => split(i)} className="rounded border border-emerald-300 px-1.5 py-1 text-xs font-medium text-emerald-700 hover:bg-emerald-50">
                            {t("actions.split")}
                          </button>
                        )}
                        {!firstOfCode && siblings > 1 && (
                          <button type="button" tabIndex={-1} onClick={() => removeRow(i)} aria-label={t("terminal.removeRow")} className="rounded border border-stone-300 px-1.5 py-1 text-xs text-stone-600 hover:bg-stone-100">✕</button>
                        )}
                      </div>
                    </td>
                    <td className="text-center font-mono tabular-nums text-stone-700">{d(r.code)}</td>
                    <td className="pr-2">
                      <span className="block truncate">{t(`receipt.codes.${r.code}` as TranslationKey)}</span>
                      {r.code === "15" && (
                        <input
                          value={r.note}
                          onChange={(e) => updateRow(i, { note: e.target.value })}
                          maxLength={200}
                          tabIndex={-1}
                          placeholder={t("receipt.note")}
                          className="mt-0.5 w-full rounded border border-stone-300 bg-white px-1 text-sm"
                        />
                      )}
                    </td>
                    <td className="py-1">
                      <input
                        ref={(el) => {
                          amountRefs.current[i] = el;
                        }}
                        value={r.amount}
                        onChange={(e) => updateRow(i, { amount: e.target.value })}
                        onKeyDown={(e) => onAmountKey(e, i)}
                        onFocus={(e) => e.target.select()}
                        inputMode="decimal"
                        autoComplete="off"
                        disabled={!ctx || !!blocked}
                        aria-label={`${t("receipt.taka")} ${r.code}`}
                        aria-invalid={bad}
                        placeholder="0.00"
                        className={`w-full rounded border bg-white px-2 py-1 text-right font-mono tabular-nums focus:outline-2 focus:outline-blue-700 disabled:bg-stone-50 ${bad ? "border-rose-500" : "border-stone-400"}`}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-stone-400">
                <td colSpan={3} className="py-2 text-right font-semibold">{t("receipt.total")} =</td>
                <td className="py-2 text-right font-mono text-lg font-bold tabular-nums text-emerald-700">{formatMoney(total)}</td>
              </tr>
            </tfoot>
          </table>

          <div className="mt-2 space-y-0.5 text-sm">
            <p><span className="text-stone-600">{t("receipt.inWords")} (EN):</span> {words.en}</p>
            <p lang="bn"><span className="text-stone-600">টাকা (কথায়):</span> {words.bn}</p>
          </div>

          <fieldset className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-stone-300 pt-3">
            <legend className="sr-only">{t("receipt.paymentMode")}</legend>
            <span className="text-sm text-stone-600">{t("receipt.paymentMode")}:</span>
            {PAYMENT_MODES.map((pm) => (
              <label key={pm} className="flex items-center gap-1 text-sm">
                <input type="radio" name="mode" checked={mode === pm} onChange={() => setMode(pm)} tabIndex={-1} />
                {t(`paymentModes.${pm}` as TranslationKey)}
              </label>
            ))}
            {mode !== "CASH" && (
              <input
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                maxLength={60}
                placeholder={t("receipt.reference")}
                aria-label={t("receipt.reference")}
                className="rounded border border-stone-400 bg-white px-2 py-1 font-mono text-sm"
              />
            )}
          </fieldset>

          {correction && (
            <div className="mt-3 grid gap-3 rounded-md border border-amber-300 bg-amber-50 p-3 sm:grid-cols-[1fr_12rem]">
              <label className="block text-sm">
                {t("correction.reason")}
                <input value={fixReason} onChange={(e) => setFixReason(e.target.value)} maxLength={400} className="mt-1 w-full rounded border border-stone-400 bg-white px-2 py-1" />
              </label>
              <label className="block text-sm">
                {t("terminal.pin")}
                <input type="password" inputMode="numeric" autoComplete="off" maxLength={6} value={fixPin}
                  onChange={(e) => setFixPin(normalizeBengaliDigits(e.target.value).replace(/\D/g, ""))}
                  className="mt-1 w-full rounded border border-stone-400 bg-white px-2 py-1 font-mono tracking-[0.4em]" />
              </label>
            </div>
          )}

          {error && <p role="alert" className="mt-3 rounded-md bg-rose-50 p-2 text-sm text-rose-800">{error}</p>}

          <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-stone-300 pt-3">
            <button type="button" onClick={clearForm} className="min-h-11 rounded-md border border-stone-400 px-4 text-sm hover:bg-stone-100">
              {t("actions.clear")}
            </button>
            <p className="text-xs text-stone-500">{t("terminal.keyboardHelp")}</p>
            <button
              type="button"
              onClick={() => void save()}
              disabled={!ctx || !!blocked || busy !== null}
              className="min-h-11 rounded-md bg-emerald-600 px-5 font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              {busy === "save" ? t("terminal.saving") : correction ? `💾 ${t("correction.save")}` : `💾 ${t("actions.saveAndPrint")}`}
            </button>
          </div>
        </section>

        {/* ── Member 360° quick summary ── */}
        <aside className="space-y-3 rounded-lg border border-stone-300 bg-white p-4 shadow-sm" aria-label={t("terminal.summaryTitle")}>
          <h2 className="font-semibold text-blue-900">{t("terminal.summaryTitle")}</h2>
          {m ? (
            <>
              <div className="flex gap-2">
                {m.photoUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element -- authenticated private file
                  <img src={`/api/files/${m.photoUrl}`} alt="" className="h-[90px] w-[70px] rounded border object-cover" />
                ) : (
                  <div className="h-[90px] w-[70px] rounded border bg-stone-100" />
                )}
                <div className="flex flex-1 flex-col">
                  <span className="text-xs text-stone-600">{t("terminal.specimenSignature")}</span>
                  {m.signatureUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element -- authenticated private file
                    <img src={`/api/files/${m.signatureUrl}`} alt={t("terminal.specimenSignature")} className="h-[70px] w-full rounded border object-contain" />
                  ) : (
                    <div className="h-[70px] rounded border bg-stone-50" />
                  )}
                </div>
              </div>
              <div className="text-sm">
                <p className="font-semibold">{m.fullNameEn}</p>
                <p lang="bn">{m.fullNameBn}</p>
                <p className="text-stone-600">{t("terminal.parish")}: {m.churchName}</p>
                <p className="text-stone-600">{t("terminal.mobile")}: <span className="font-mono">{d(m.mobileNumber)}</span></p>
              </div>
              <Summary ctx={ctx!} />
              <button type="button" onClick={quickFill} className="min-h-11 w-full rounded-md bg-amber-600 px-3 font-semibold text-white hover:bg-amber-700">
                ⚡ {t("actions.quickFill")}
              </button>
              <Link href={`/members/${m.id}`} className="block text-center text-sm text-blue-800 underline">📖 {t("terminal.openProfile")}</Link>
            </>
          ) : (
            <p className="text-sm text-stone-600">{t("terminal.memberPrompt")}</p>
          )}

          {lastReceipt && (
            <div className="space-y-2 rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900" role="status">
              <p>{t("terminal.saved", { no: d(lastReceipt.receiptNumber), scroll: d(String(lastReceipt.scrollNumber)) })}</p>
              <div className="flex flex-wrap items-center gap-2">
                <Link href={`/collections/receipts/${lastReceipt.id}`} className="underline">{t("terminal.viewReceipt")}</Link>
                <button type="button" onClick={() => setPrintNonce((n) => n + 1)} className="rounded border border-emerald-300 px-2 py-0.5">🖨 {t("actions.print")}</button>
              </div>
            </div>
          )}
          <label className="block text-sm">
            <span className="text-stone-600">{t("terminal.printLayout")}</span>
            <select value={layout} onChange={(e) => chooseLayout(e.target.value as PrintLayout)} className="mt-1 w-full rounded border border-stone-300 px-2 py-1">
              <option value="a5">{t("terminal.layoutA5")}</option>
              <option value="thermal">{t("terminal.layoutThermal")}</option>
            </select>
          </label>
        </aside>
      </main>

      {lastReceipt && (
        <div className="hidden print:block">
          <ReceiptPrint receipt={lastReceipt} org={org} layout={layout} />
        </div>
      )}
    </>
  );
}

function Summary({ ctx }: { ctx: TerminalContext }) {
  const { t, formatMoney } = useLanguage();
  const s = ctx.summary;
  const Line = ({ label, value, tone }: { label: string; value: string; tone?: string }) => (
    <div className="flex justify-between gap-2">
      <span className="truncate text-stone-600">{label}</span>
      <span className={`font-mono tabular-nums ${tone ?? ""}`}>{value}</span>
    </div>
  );
  return (
    <div className="space-y-2 border-t pt-2 text-sm">
      <p className="text-xs font-semibold uppercase tracking-wide text-stone-500">{t("terminal.accountsTitle")}</p>
      {s.share && <Line label={`${t("terminal.share")} (${s.share.accountNumber})`} value={formatMoney(s.share.balance)} />}
      {s.share && money(s.share.lien).gt(0) && <Line label={`  ${t("terminal.lien")}`} value={formatMoney(s.share.lien)} tone="text-amber-700" />}
      {s.savings.map((g) => (
        <div key={g.accountNumber}>
          <Line label={`${t("terminal.savings")} (${g.accountNumber})`} value={formatMoney(g.balance)} />
          {money(g.lien).gt(0) && <Line label={`  ${t("terminal.lien")}`} value={formatMoney(g.lien)} tone="text-amber-700" />}
        </div>
      ))}
      {s.terms.map((tm) => (
        <div key={tm.accountNumber} className={tm.status === "DEFAULTER" ? "rounded bg-red-50 px-1" : ""}>
          <Line label={`${tm.accountNumber} (${formatMoney(tm.monthlyInstallment, { symbol: false })}/mo)`} value={formatMoney(tm.principalDeposited)} />
          <Line label={`  ${t("terminal.dueThisMonth")}`} value={formatMoney(tm.dueNow)} tone={money(tm.dueNow).gt(0) ? "text-amber-700" : ""} />
          {money(tm.fineDue).gt(0) && <Line label={`  ${t("terminal.unpaidFines")}`} value={formatMoney(tm.fineDue)} tone="text-rose-700" />}
        </div>
      ))}
      {s.loans.map((l) => (
        <div key={l.accountNumber} className={l.lifecycleStatus === "DEFAULTER" ? "rounded bg-red-50 px-1" : ""}>
          <p className="font-medium">{l.accountNumber}{l.lifecycleStatus !== "ACTIVE" && <span className="ml-1 text-xs text-red-800">{t(`status.${l.lifecycleStatus}` as TranslationKey)}</span>}</p>
          <Line label={`  ${t("terminal.principalOut")}`} value={formatMoney(l.principalOutstanding)} />
          <Line label={`  ${t("terminal.nextKisti")}`} value={formatMoney(l.nextKisti)} />
          <Line label={`  ${t("terminal.dueThisMonth")}`} value={formatMoney(money(l.principalDue).plus(l.interestDue))} tone={money(l.principalDue).plus(l.interestDue).gt(0) ? "text-amber-700" : ""} />
          <Line label={`  ${t("terminal.unpaidFines")}`} value={formatMoney(l.fineDue)} tone={money(l.fineDue).gt(0) ? "text-rose-700" : ""} />
        </div>
      ))}
      {s.leases.map((l) => (
        <div key={l.leaseNumber}>
          <p className="truncate font-medium">{l.leaseNumber} · {l.assetName}</p>
          <Line label={`  ${t("terminal.outstanding")}`} value={formatMoney(l.outstandingBalance)} />
          <Line label={`  ${t("terminal.dueThisMonth")}`} value={formatMoney(money(l.rentalPrincipalDue).plus(l.rentalProfitDue))} />
        </div>
      ))}
      {s.fdrs.map((f) => (
        <Line key={f.accountNumber} label={`${f.accountNumber}${f.funded ? "" : ` · ${t("terminal.unfunded")}`}`} value={formatMoney(f.principal)} />
      ))}
    </div>
  );
}
