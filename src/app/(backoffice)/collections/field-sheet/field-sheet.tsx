"use client";

import { useRouter } from "next/navigation";
import { useLanguage } from "@/components/language-provider";
import type { PrintOrg } from "@/components/receipt-print";
import { toBengaliDigits } from "@/lib/formatters";
import type { FieldCollectionSheet } from "@/modules/collections/field";

const BLANK_COLS = ["share", "savings", "scheme", "loan", "fine", "collected", "sign"] as const;

/** দৈনিক মাঠ আদায় শীট — A4 landscape; the blank columns are filled in by hand in the field. */
export function FieldSheet({ officers, sheet, org }: { officers: { id: string; fullNameEn: string; fullNameBn: string | null }[]; sheet: FieldCollectionSheet | null; org: PrintOrg }) {
  const { t, locale, formatMoney, formatDate } = useLanguage();
  const router = useRouter();
  const d = (v: string | number) => (locale === "bn" ? toBengaliDigits(String(v)) : String(v));
  const m = (v: string) => (v === "0.00" ? "" : formatMoney(v, { symbol: false }));

  return (
    <main className="flex flex-col items-center gap-4 p-4 print:block print:p-0">
      <style>{"@page { size: A4 landscape; margin: 8mm; } @media print { html, body { background: #fff !important; } }"}</style>
      <div className="flex w-[297mm] max-w-full flex-wrap items-center justify-between gap-2 print:hidden">
        <h1 className="text-xl font-semibold text-blue-900">{t("fieldSheet.title")}</h1>
        <div className="flex items-center gap-2">
          <label className="text-sm">{t("fieldSheet.officer")}
            <select value={sheet?.officer.id ?? ""} onChange={(e) => router.push(`/collections/field-sheet?officer=${e.target.value}`)} className="ml-2 min-h-10 rounded border border-stone-400 px-2">
              <option value="" disabled>{t("fieldSheet.pick")}</option>
              {officers.map((o) => <option key={o.id} value={o.id}>{locale === "bn" ? o.fullNameBn ?? o.fullNameEn : o.fullNameEn}</option>)}
            </select>
          </label>
          {sheet && <button type="button" onClick={() => window.print()} className="min-h-10 rounded-md bg-blue-900 px-4 text-sm font-medium text-white hover:bg-blue-800">🖨 {t("actions.print")}</button>}
        </div>
      </div>

      {sheet && (
        <section className="w-[297mm] max-w-full overflow-x-auto bg-white p-[8mm] text-black shadow-lg print:w-auto print:overflow-visible print:p-0 print:shadow-none">
          <header className="mb-[3mm] flex items-end justify-between border-b-2 border-blue-900 pb-[2mm]">
            <div>
              <p className="text-[4.4mm] font-bold text-blue-900">{locale === "bn" ? org.nameBn : org.nameEn}</p>
              <p className="text-[3.6mm] font-semibold">{t("fieldSheet.title")}</p>
            </div>
            <div className="text-right text-[3mm]">
              <p>{t("fieldSheet.officer")}: <b>{locale === "bn" ? sheet.officer.fullNameBn : sheet.officer.fullNameEn}</b></p>
              {sheet.officer.areaEn && <p>{t("fieldSheet.area")}: {locale === "bn" ? sheet.officer.areaBn : sheet.officer.areaEn}</p>}
              <p>{t("fieldSheet.date")}: {formatDate(sheet.date)}</p>
            </div>
          </header>
          {sheet.rows.length === 0 ? (
            <p className="py-6 text-center text-stone-500">{t("fieldSheet.noMembers")}</p>
          ) : (
            <table className="w-full border-collapse text-[2.7mm]">
              <thead>
                <tr className="bg-stone-100">
                  {(["sl", "memberNo", "name", "phone", "schemeDue", "loanDue", "totalDue", ...BLANK_COLS] as const).map((c) => (
                    <th key={c} className="border border-stone-500 px-[1mm] py-[1mm] text-left font-semibold">{t(`fieldSheet.${c}`)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {sheet.rows.map((r, i) => (
                  <tr key={r.id} className="break-inside-avoid">
                    <td className="border border-stone-400 px-[1mm] py-[1.6mm]">{d(i + 1)}</td>
                    <td className="border border-stone-400 px-[1mm] font-mono">{r.memberNumber}</td>
                    <td className="border border-stone-400 px-[1mm]">{locale === "bn" ? r.fullNameBn : r.fullNameEn}{r.isDefaulter && <span className="ml-1 font-bold text-rose-700">({t("fieldSheet.defaulter")})</span>}</td>
                    <td className="border border-stone-400 px-[1mm] font-mono">{r.mobileNumber}</td>
                    <td className="border border-stone-400 px-[1mm] text-right font-mono">{m(r.schemeDue)}</td>
                    <td className="border border-stone-400 px-[1mm] text-right font-mono">{m(r.loanDue)}</td>
                    <td className="border border-stone-400 px-[1mm] text-right font-mono font-semibold">{m(r.totalDue)}</td>
                    {BLANK_COLS.map((c) => <td key={c} className={`border border-stone-400 ${c === "sign" ? "w-[28mm]" : "w-[17mm]"}`} />)}
                  </tr>
                ))}
                <tr className="font-bold">
                  <td colSpan={6} className="border border-stone-500 px-[1mm] py-[1.6mm] text-right">{t("fieldSheet.grandTotal")}</td>
                  <td className="border border-stone-500 px-[1mm] text-right font-mono">{m(sheet.totalDue)}</td>
                  {BLANK_COLS.map((c) => <td key={c} className="border border-stone-500" />)}
                </tr>
              </tbody>
            </table>
          )}
          <footer className="mt-[14mm] flex justify-between text-[3mm]">
            <p className="border-t border-black px-[6mm] pt-[1mm]">{t("fieldSheet.officerSign")}</p>
            <p className="border-t border-black px-[6mm] pt-[1mm]">{t("fieldSheet.managerSign")}</p>
          </footer>
        </section>
      )}
    </main>
  );
}
