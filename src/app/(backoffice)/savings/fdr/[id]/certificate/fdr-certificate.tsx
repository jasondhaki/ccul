"use client";

import { useLanguage } from "@/components/language-provider";
import type { PrintOrg } from "@/components/receipt-print";
import { formatBdt, formatDateBd, toBengaliDigits } from "@/lib/formatters";
import { translate, type TranslationKey } from "@/lib/i18n";
import { amountInWords } from "@/lib/number-to-words";

interface Cert {
  accountNumber: string;
  principal: string;
  rate: string;
  tenureMonths: number;
  payoutMode: string;
  maturityAmount: string;
  startDate: string;
  maturityDate: string;
  status: string;
  totalInterest: string;
  periodicPayout: string | null;
  funded: boolean;
  depositReceiptNo: string | null;
  member: {
    memberNumber: string;
    fullNameEn: string;
    fullNameBn: string;
    fatherOrHusbandName: string;
    presentAddress: string;
    photoUrl: string | null;
    nominees: { fullName: string; relationship: string; share: string }[];
  };
}

const bi = (k: TranslationKey) => `${translate("bn", k)} / ${translate("en", k)}`;

/** স্থায়ী আমানত সনদপত্র — A4 portrait, bilingual labels, unfunded certificates are watermarked. */
export function FdrCertificate({ org, cert: c }: { org: PrintOrg; cert: Cert }) {
  const { t, locale } = useLanguage();
  const bnDigits = (s: string) => toBengaliDigits(s);
  const words = amountInWords(c.principal);
  const Row = ({ label, children }: { label: string; children: React.ReactNode }) => (
    <tr className="border-b border-stone-300">
      <th className="w-[42%] py-[2mm] pr-[3mm] text-left align-top font-semibold">{label}</th>
      <td className="py-[2mm]">{children}</td>
    </tr>
  );

  return (
    <main className="flex flex-col items-center gap-4 p-6 print:block print:p-0">
      <style>{"@page { size: A4 portrait; margin: 0; } @media print { html, body { background: #fff !important; } * { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }"}</style>
      <div className="flex w-[210mm] max-w-full items-center justify-between print:hidden">
        <h1 className="text-xl font-semibold text-blue-900">{t("schemes.certificate")} · {c.accountNumber}</h1>
        <button type="button" onClick={() => window.print()} className="min-h-10 rounded-md bg-blue-900 px-4 text-sm font-medium text-white hover:bg-blue-800">🖨 {t("actions.print")}</button>
      </div>
      {!c.funded && <p role="alert" className="w-[210mm] max-w-full rounded-md bg-amber-50 p-3 text-sm text-amber-800 print:hidden">{t("schemes.unfunded")}</p>}

      <section className="relative h-[297mm] w-[210mm] overflow-hidden bg-white p-[12mm] text-[3.6mm] text-black shadow-lg print:shadow-none">
        <div className="flex h-full flex-col border-[1.5mm] border-double border-blue-900 p-[8mm]">
          {!c.funded && (
            <p aria-hidden className="pointer-events-none absolute inset-0 flex items-center justify-center text-[22mm] font-black text-rose-600/15 [transform:rotate(-30deg)]">UNFUNDED / অপরিশোধিত</p>
          )}
          {c.status === "CLOSED" && (
            <p aria-hidden className="pointer-events-none absolute inset-0 flex items-center justify-center text-[24mm] font-black text-stone-500/20 [transform:rotate(-30deg)]">ENCASHED / নগদায়িত</p>
          )}
          <header className="text-center">
            <p className="text-[6mm] font-bold text-blue-900" lang="bn">{org.nameBn}</p>
            <p className="text-[4.4mm] font-semibold text-blue-900">{org.nameEn}</p>
            <p lang="bn">{org.addressBn}</p>
            <p lang="bn">ফোন: {bnDigits(org.phone)} · রেজিঃ- {bnDigits(org.regNo)}, সংশোধিত রেজিঃ- {bnDigits(org.amendedRegNo)}</p>
            <p className="mx-auto mt-[5mm] inline-block border-y-2 border-blue-900 px-[6mm] py-[1.5mm] text-[6mm] font-bold tracking-wide" lang="bn">
              {translate("bn", "schemes.certTitle")}
            </p>
            <p className="text-[4.2mm] font-semibold uppercase tracking-[0.2em]">{translate("en", "schemes.certTitle")}</p>
          </header>

          <div className="mt-[6mm] flex items-start justify-between gap-[6mm]">
            <p className="text-[4.2mm]">{bi("schemes.certNo")}: <b className="font-mono">{c.accountNumber}</b></p>
            {c.member.photoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element -- authenticated private file
              <img src={`/api/files/${c.member.photoUrl}`} alt="" className="h-[40mm] w-[32mm] border border-black object-cover" />
            ) : (
              <div className="h-[40mm] w-[32mm] border border-black" />
            )}
          </div>

          <table className="mt-[4mm] w-full">
            <tbody>
              <Row label={bi("schemes.depositor")}>{c.member.fullNameEn} (<span lang="bn">{c.member.fullNameBn}</span>) · {translate("en", "receipt.memberNo")} <b className="font-mono">{c.member.memberNumber}</b></Row>
              <Row label={bi("schemes.fatherHusband")}>{c.member.fatherOrHusbandName}</Row>
              <Row label={bi("schemes.address")}>{c.member.presentAddress}</Row>
              <Row label={bi("schemes.principal")}><b className="font-mono text-[4.6mm]">{formatBdt(c.principal, "en")}</b></Row>
              <Row label={bi("schemes.inWords")}>{words.en}<br /><span lang="bn">{words.bn}</span></Row>
              <Row label={bi("schemes.rate")}><span className="font-mono">{c.rate}%</span></Row>
              <Row label={bi("schemes.tenure")}>{translate("en", "schemes.months", { n: c.tenureMonths })} / {translate("bn", "schemes.months", { n: c.tenureMonths })}</Row>
              <Row label={bi("schemes.payoutMode")}>
                {translate("en", `schemes.payoutModes.${c.payoutMode}` as TranslationKey)} / {translate("bn", `schemes.payoutModes.${c.payoutMode}` as TranslationKey)}
                {c.periodicPayout && <> · <span className="font-mono">{formatBdt(c.periodicPayout, "en")}</span></>}
              </Row>
              <Row label={bi("schemes.startDate")}><span className="font-mono">{formatDateBd(c.startDate)}</span></Row>
              <Row label={bi("schemes.maturityDate")}><span className="font-mono">{formatDateBd(c.maturityDate)}</span></Row>
              <Row label={bi("schemes.maturity")}><b className="font-mono">{formatBdt(c.maturityAmount, "en")}</b> ({translate("en", "schemes.totalInterest")}: <span className="font-mono">{formatBdt(c.totalInterest, "en")}</span>)</Row>
              <Row label={bi("schemes.nominees")}>
                {c.member.nominees.length === 0 ? "—" : c.member.nominees.map((n) => `${n.fullName} (${n.relationship}, ${n.share}%)`).join("; ")}
              </Row>
              <Row label={bi("schemes.depositReceipt")}><span className="font-mono">{c.depositReceiptNo ? `#${c.depositReceiptNo}` : "—"}</span></Row>
            </tbody>
          </table>

          <footer className="mt-auto grid grid-cols-3 gap-[8mm] text-center text-[3.4mm]">
            {(["schemes.secretary", "schemes.manager", "schemes.authorized"] as const).map((k) => (
              <div key={k}><div className="h-[14mm]" /><p className="border-t border-black pt-[1mm]">{bi(k)}</p></div>
            ))}
          </footer>
          <p className="mt-[3mm] text-center text-[3mm] text-stone-600">{bi("schemes.issuedOn")}: {formatDateBd(new Date(), locale === "bn" ? "bn" : "en")}</p>
        </div>
      </section>
    </main>
  );
}
