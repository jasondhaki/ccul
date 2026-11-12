"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { useLanguage } from "@/components/language-provider";
import type { PrintOrg } from "@/components/receipt-print";
import { formatDateBd, normalizeBengaliDigits, toBengaliDigits } from "@/lib/formatters";
import type { TranslationKey } from "@/lib/i18n";
import { Decimal, money, sum } from "@/lib/money";
import { amountInWords } from "@/lib/number-to-words";
import { FIELD_PAYMENT_MODES, FIELD_SUBTYPES, type ReceiptCode } from "@/lib/receipt-codes";
import type { TerminalContext } from "@/modules/collections/queries";

type Mode = (typeof FIELD_PAYMENT_MODES)[number];
/** Display order: deposits collected every visit first, then loan kisti, fines last. Rows with a due float to the top. */
const ORDER: ReceiptCode[] = ["08", "07", "02", "03", "13", "14", "15", "01", "04", "05", "06", "09"];

interface Line {
  key: string;
  rowCode: ReceiptCode;
  subTypeKey: string;
  targetSubAccountId: string | null;
  accountNumber: string | null;
  due: string;
  amount: string;
}
interface Slip {
  slipNo: string;
  at: Date;
  mode: Mode;
  trxId: string;
  lines: Line[];
  total: Decimal;
}

const parse = (s: string): Decimal | null => {
  const v = normalizeBengaliDigits(s).replace(/[,\s৳]/g, "");
  if (v === "") return null;
  return /^\d{1,13}(\.\d{1,2})?$/.test(v) ? money(v) : null;
};

export function CollectSheet({ ctx, org, officer }: { ctx: TerminalContext; org: PrintOrg; officer: { nameEn: string; nameBn: string | null } }) {
  const { t, locale, formatMoney } = useLanguage();
  const bn = locale === "bn";
  const d = (s: string) => (bn ? toBengaliDigits(s) : s);
  const router = useRouter();

  const [lines, setLines] = useState<Line[]>(() =>
    ORDER.flatMap((code) =>
      ctx.options[code]
        .filter((o) => FIELD_SUBTYPES.has(o.subTypeKey))
        .map((o, i) => ({
          key: `${code}-${o.subTypeKey}-${o.targetId ?? i}`,
          rowCode: code,
          subTypeKey: o.subTypeKey,
          targetSubAccountId: o.targetId,
          accountNumber: o.accountNumber,
          due: o.suggestedDue,
          amount: money(o.suggestedDue).gt(0) ? o.suggestedDue : "",
        })),
    ).sort((a, b) => Number(money(b.due).gt(0)) - Number(money(a.due).gt(0))),
  );
  const [mode, setMode] = useState<Mode>("CASH");
  const [trxId, setTrxId] = useState("");
  const [idemKey] = useState(() => crypto.randomUUID()); // one key per sheet: retries can never double-stage
  const [busy, setBusy] = useState(false);
  const [slow, setSlow] = useState(false);
  const [online, setOnline] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [slip, setSlip] = useState<Slip | null>(null);
  const slowTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);

  const parsed = useMemo(() => lines.map((l) => ({ l, v: parse(l.amount) })), [lines]);
  const invalid = parsed.some((p) => p.l.amount.trim() !== "" && p.v === null);
  const filled = parsed.filter((p): p is { l: Line; v: Decimal } => !!p.v && p.v.gt(0));
  const total = sum(filled.map((p) => p.v));

  const submit = async () => {
    if (busy) return;
    setError(null);
    if (invalid) return setError(t("field.invalidAmount"));
    if (filled.length === 0) return setError(t("field.noLines"));
    if (mode !== "CASH" && !trxId.trim()) return setError(t("validation.required"));
    setBusy(true);
    slowTimer.current = setTimeout(() => setSlow(true), 2500);
    try {
      const res = await fetch("/api/collections/batch-items", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          idempotencyKey: idemKey,
          memberId: ctx.member.id,
          paymentMode: mode,
          externalTrxId: mode === "CASH" ? undefined : trxId.trim(),
          lineItems: filled.map(({ l, v }) => ({ rowCode: l.rowCode, subTypeKey: l.subTypeKey, targetSubAccountId: l.targetSubAccountId ?? undefined, amount: v.toFixed(2) })),
          expectedTotalAmount: total.toFixed(2),
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        const issues = Array.isArray(body.issues) ? body.issues.map((i: { message: string }) => t(i.message as TranslationKey)).join(" ") : null;
        setError(body.message ?? issues ?? body.error ?? `HTTP ${res.status}`);
        return;
      }
      setSlip({ slipNo: body.provisionalSlipNo, at: new Date(body.collectedAt), mode, trxId: trxId.trim(), lines: filled.map((p) => ({ ...p.l, amount: p.v.toFixed(2) })), total });
    } catch {
      setError(t("field.retry"));
    } finally {
      if (slowTimer.current) clearTimeout(slowTimer.current);
      setSlow(false);
      setBusy(false);
    }
  };

  const name = bn && ctx.member.fullNameBn ? ctx.member.fullNameBn : ctx.member.fullNameEn;
  const label = (l: Line) => t(`receipt.subTypes.${l.subTypeKey}` as TranslationKey);

  if (slip) {
    const words = amountInWords(slip.total);
    const time = slip.at.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Dhaka" });
    return (
      <main className="space-y-3 p-3">
        <section aria-label={t("field.slipTitle")} className="rounded-lg border bg-white p-4 text-sm print:border-0 print:p-0">
          <div className="text-center">
            <div className="font-semibold">{bn ? org.nameBn : org.nameEn}</div>
            <div className="text-xs text-gray-600">{t("org.phone", { phone: d(org.phone) })}</div>
            <div className="mt-2 inline-block rounded border border-gray-800 px-2 font-semibold">{t("field.slipTitle")}</div>
          </div>
          <dl className="mt-3 grid grid-cols-2 gap-x-2 gap-y-1">
            <dt className="text-gray-600">{t("field.slipNo")}</dt>
            <dd className="text-right font-mono">{slip.slipNo}</dd>
            <dt className="text-gray-600">{t("receipt.date")}</dt>
            <dd className="text-right">{formatDateBd(slip.at, locale)} {d(time)}</dd>
            <dt className="text-gray-600">{t("receipt.memberNo")}</dt>
            <dd className="text-right">{d(ctx.member.memberNumber)} · {name}</dd>
            <dt className="text-gray-600">{t("field.paymentMode")}</dt>
            <dd className="text-right">{t(`paymentModes.${slip.mode}`)}{slip.trxId && ` · ${slip.trxId}`}</dd>
          </dl>
          <table className="mt-3 w-full">
            <tbody>
              {slip.lines.map((l) => (
                <tr key={l.key} className="border-t">
                  <td className="py-1">
                    {d(l.rowCode)} {label(l)}
                    {l.accountNumber && <span className="block text-xs text-gray-500">{l.accountNumber}</span>}
                  </td>
                  <td className="py-1 text-right">{formatMoney(l.amount)}</td>
                </tr>
              ))}
              <tr className="border-t-2 border-gray-800 font-semibold">
                <td className="py-1">{t("field.total")}</td>
                <td className="py-1 text-right">{formatMoney(slip.total)}</td>
              </tr>
            </tbody>
          </table>
          <p className="mt-1 text-xs">{bn ? words.bn : words.en}</p>
          <p className="mt-2 text-xs">{t("field.collector")}: {bn && officer.nameBn ? officer.nameBn : officer.nameEn}</p>
          <p className="mt-2 rounded bg-amber-50 p-2 text-xs text-amber-900">{t("field.slipNote")}</p>
        </section>
        <div className="grid grid-cols-2 gap-2 print:hidden">
          <button type="button" onClick={() => window.print()} className="min-h-12 rounded-md border bg-white font-medium">
            🖨 {t("field.printSlip")}
          </button>
          <button
            type="button"
            onClick={() => {
              router.push("/field/due-list");
              router.refresh();
            }}
            className="min-h-12 rounded-md bg-blue-800 font-medium text-white"
          >
            {t("field.nextMember")} →
          </button>
        </div>
      </main>
    );
  }

  return (
    <main className="space-y-3 p-3">
      <div className="flex items-center justify-between">
        <Link href="/field/due-list" className="flex min-h-12 min-w-12 items-center text-blue-800">
          ← {t("field.back")}
        </Link>
        <span role="status" className={`rounded-full px-2 py-0.5 text-xs ${!online ? "bg-red-100 text-red-800" : slow ? "bg-amber-100 text-amber-900" : "bg-green-100 text-green-800"}`}>
          {!online ? t("field.offline") : slow ? t("common.slowNetwork") : t("common.online")}
        </span>
      </div>
      <header>
        <h1 className="text-lg font-semibold">{name}</h1>
        <p className="text-sm text-gray-600">
          #{d(ctx.member.memberNumber)} · {d(ctx.member.mobileNumber)}
        </p>
      </header>

      {/* Bottom sheet: dues pre-filled, so a normal visit is tap member → tap confirm. */}
      <section aria-label={t("field.collectTitle")} className="space-y-3 rounded-t-2xl border bg-white p-3 shadow-lg">
        <h2 className="font-semibold">{t("field.collectTitle")}</h2>
        <ul className="space-y-2">
          {lines.map((l, i) => (
            <li key={l.key} className="flex items-center gap-2">
              <label htmlFor={`amt-${l.key}`} className="flex-1 text-sm">
                <span className="font-mono text-xs text-gray-500">{d(l.rowCode)}</span> {label(l)}
                {l.accountNumber && <span className="block text-xs text-gray-500">{l.accountNumber}</span>}
                {money(l.due).gt(0) && (
                  <span className="block text-xs text-blue-800">
                    {t("field.totalDue")}: {formatMoney(l.due)}
                  </span>
                )}
              </label>
              <input
                id={`amt-${l.key}`}
                inputMode="decimal"
                value={l.amount}
                onChange={(e) => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)))}
                className={`min-h-12 w-32 rounded-md border px-2 text-right text-base ${l.amount.trim() && parse(l.amount) === null ? "border-red-500" : ""}`}
                placeholder="0"
              />
            </li>
          ))}
        </ul>

        <fieldset>
          <legend className="mb-1 text-sm text-gray-600">{t("field.paymentMode")}</legend>
          <div className="grid grid-cols-4 gap-1">
            {FIELD_PAYMENT_MODES.map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={mode === m}
                onClick={() => setMode(m)}
                className={`min-h-12 rounded-md border text-sm ${mode === m ? "border-blue-800 bg-blue-800 text-white" : "bg-white"}`}
              >
                {t(`paymentModes.${m}`)}
              </button>
            ))}
          </div>
        </fieldset>
        {mode !== "CASH" && (
          <input value={trxId} onChange={(e) => setTrxId(e.target.value)} placeholder={t("field.trxId")} aria-label={t("field.trxId")} className="min-h-12 w-full rounded-md border px-3 text-base" maxLength={60} />
        )}

        <div className="flex items-center justify-between border-t pt-2 text-lg font-semibold">
          <span>{t("field.total")}</span>
          <span>{formatMoney(total)}</span>
        </div>
        {error && (
          <p role="alert" className="rounded bg-red-50 p-2 text-sm text-red-800">
            {error}
          </p>
        )}
        <button type="button" onClick={submit} disabled={busy || !online} className="min-h-14 w-full rounded-lg bg-green-700 text-lg font-semibold text-white disabled:opacity-50">
          {busy ? t("common.loading") : `✅ ${mode === "CASH" ? t("field.confirmCash") : t("field.confirmMfs")}`}
        </button>
      </section>
    </main>
  );
}
