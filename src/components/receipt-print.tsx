"use client";

import { useLanguage } from "@/components/language-provider";
import { formatBdt, formatDateBd, toBengaliDigits } from "@/lib/formatters";
import { translate, type TranslationKey } from "@/lib/i18n";
import { RECEIPT_CODE_LIST } from "@/lib/receipt-codes";

export type PrintLayout = "a5" | "thermal";

export interface PrintableReceipt {
  receiptNumber: string;
  scrollNumber: number;
  receiptDate: string;
  totalAmount: string;
  amountInWordsEn: string;
  amountInWordsBn: string;
  paymentMode: string;
  bankOrMfsReference: string | null;
  status: string;
  createdAt: string;
  member: { memberNumber: string; fullNameEn: string; fullNameBn: string };
  collector: { fullNameEn: string; fullNameBn: string | null };
  lineItems: { rowCode: string; subTypeKey: string; accountNumber: string | null; descriptionEn: string; descriptionBn: string; amount: string }[];
}

export interface PrintOrg {
  nameEn: string;
  nameBn: string;
  addressBn: string;
  phone: string;
  regNo: string;
  amendedRegNo: string;
}

const bi = (k: TranslationKey) => `${translate("bn", k)} / ${translate("en", k)}`;

/** One copy of the official রশিদ. A5 copies show the full 15-row grid; thermal shows only paid rows. */
function Copy({ r, org, label, layout }: { r: PrintableReceipt; org: PrintOrg; label: string; layout: PrintLayout }) {
  const { locale } = useLanguage();
  const bn = locale === "bn";
  const d = (s: string) => (bn ? toBengaliDigits(s) : s);
  type Line = PrintableReceipt["lineItems"][number];
  const rows: { code: string; line: Line | null }[] = layout === "a5"
    ? RECEIPT_CODE_LIST.flatMap((code): { code: string; line: Line | null }[] => {
        const lines = r.lineItems.filter((l) => l.rowCode === code);
        return lines.length ? lines.map((l) => ({ code, line: l })) : [{ code, line: null }];
      })
    : r.lineItems.map((l) => ({ code: l.rowCode, line: l }));
  const thermal = layout === "thermal";

  return (
    <section className={thermal ? "w-[72mm] px-[1mm] py-[2mm] text-[2.6mm] leading-tight" : "flex h-[148mm] w-[105mm] flex-col px-[4mm] py-[3mm] text-[2.35mm] leading-tight"}>
      <header className="text-center">
        <p className="font-bold text-[3.1mm]" lang="bn">{org.nameBn}</p>
        <p className="font-semibold">{org.nameEn}</p>
        <p lang="bn">{org.addressBn}</p>
        <p lang="bn">ফোন: {toBengaliDigits(org.phone)} · রেজিঃ- {toBengaliDigits(org.regNo)}, সংশোধিত রেজিঃ- {toBengaliDigits(org.amendedRegNo)}</p>
        <p className="mt-[0.8mm] inline-block border border-black px-[2mm] font-bold">
          {translate("bn", "receipt.title")} · {label}
        </p>
      </header>

      {r.status === "REVERSED" && <p className="mt-[1mm] border-2 border-black text-center text-[3.2mm] font-black tracking-widest">REVERSED / বাতিল</p>}

      <div className="mt-[1.2mm] grid grid-cols-2 gap-x-[2mm] gap-y-[0.4mm]">
        <p>{bi("receipt.receiptNo")}: <b className="font-mono">{d(r.receiptNumber)}</b></p>
        <p>{bi("receipt.date")}: <b className="font-mono">{formatDateBd(r.receiptDate, locale)}</b></p>
        <p>{bi("receipt.memberNo")}: <b className="font-mono">{d(r.member.memberNumber)}</b></p>
        <p>{bi("receipt.scrollNo")}: <b className="font-mono">{d(String(r.scrollNumber))}</b></p>
        <p className="col-span-2 truncate">{bi("receipt.name")}: <b>{r.member.fullNameEn}</b> (<span lang="bn">{r.member.fullNameBn}</span>)</p>
      </div>

      <table className="mt-[1mm] w-full border-collapse [&_td]:border [&_td]:border-black [&_td]:px-[0.8mm] [&_th]:border [&_th]:border-black [&_th]:px-[0.8mm]">
        <thead>
          <tr className="text-left">
            <th className="w-[22%]">{translate("bn", "receipt.accountNo")}</th>
            <th className="w-[8%] text-center">{translate("bn", "receipt.code")}</th>
            <th>{translate("bn", "receipt.description")}</th>
            <th className="w-[22%] text-right">{translate("bn", "receipt.taka")}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ code, line }, i) => (
            <tr key={`${code}-${i}`}>
              <td className="truncate font-mono">{line?.accountNumber ?? ""}</td>
              <td className="text-center font-mono">{d(code)}</td>
              <td className="truncate">{line ? (bn ? line.descriptionBn : line.descriptionEn) : translate(locale, `receipt.codes.${code}` as TranslationKey)}</td>
              <td className="text-right font-mono tabular-nums">{line ? formatBdt(line.amount, locale, { symbol: false }) : ""}</td>
            </tr>
          ))}
          <tr className="font-bold">
            <td colSpan={3} className="text-right">{bi("receipt.total")}</td>
            <td className="text-right font-mono tabular-nums">{formatBdt(r.totalAmount, locale)}</td>
          </tr>
        </tbody>
      </table>

      <p className="mt-[1mm]"><b>{translate("bn", "receipt.inWords")}:</b> <span lang="bn">{r.amountInWordsBn}</span></p>
      <p><b>In words:</b> {r.amountInWordsEn}</p>
      <p>
        {bi("receipt.paymentMode")}: {translate(locale, `paymentModes.${r.paymentMode}` as TranslationKey)}
        {r.bankOrMfsReference ? ` · ${r.bankOrMfsReference}` : ""}
      </p>

      <footer className={`${thermal ? "mt-[6mm]" : "mt-auto"} grid grid-cols-3 gap-[2mm] text-center text-[2.1mm]`}>
        <div><div className="h-[7mm]" /><p className="border-t border-black" lang="bn">{translate("bn", "receipt.depositorSignature")}</p></div>
        <div>
          <div className="flex h-[7mm] flex-col justify-end text-[1.8mm]">
            <span>{r.collector.fullNameEn}</span>
            <span className="font-mono">{new Date(r.createdAt).toLocaleString("en-GB", { timeZone: "Asia/Dhaka", hour12: false }).replace(/\//g, "-")}</span>
          </div>
          <p className="border-t border-black" lang="bn">{translate("bn", "receipt.collectorSignature")}</p>
        </div>
        <div><div className="h-[7mm]" /><p className="border-t border-black" lang="bn">{translate("bn", "receipt.managerSignature")}</p></div>
      </footer>
    </section>
  );
}

/** Print-only receipt. Wrap in a container that is `hidden print:block` (or visible for previews). */
export function ReceiptPrint({ receipt, org, layout }: { receipt: PrintableReceipt; org: PrintOrg; layout: PrintLayout }) {
  return (
    <div className="bg-white text-black">
      {/* One string child: two text children get a <!-- --> separator that <style> can't hydrate (React #418). */}
      <style>{`@page { size: ${layout === "a5" ? "210mm 148mm" : "80mm auto"}; margin: 0; }
        @media print { html, body { background: #fff !important; } * { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }`}</style>
      {layout === "a5" ? (
        <div className="flex w-[210mm] divide-x divide-dashed divide-black">
          <Copy r={receipt} org={org} layout="a5" label={`${translate("bn", "receipt.officeCopy")} / ${translate("en", "receipt.officeCopy")}`} />
          <Copy r={receipt} org={org} layout="a5" label={`${translate("bn", "receipt.memberCopy")} / ${translate("en", "receipt.memberCopy")}`} />
        </div>
      ) : (
        <Copy r={receipt} org={org} layout="thermal" label={`${translate("bn", "receipt.memberCopy")} / ${translate("en", "receipt.memberCopy")}`} />
      )}
    </div>
  );
}
