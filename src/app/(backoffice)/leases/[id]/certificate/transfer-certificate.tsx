"use client";

import { useLanguage } from "@/components/language-provider";
import type { PrintOrg } from "@/components/receipt-print";
import { formatBdt, formatDateBd, toBengaliDigits } from "@/lib/formatters";
import { translate, type TranslationKey } from "@/lib/i18n";
import { money } from "@/lib/money";

interface Cert {
  leaseNumber: string;
  assetName: string;
  assetCategory: string;
  serial: string | null;
  registration: string | null;
  vendor: string | null;
  assetCost: string;
  totalPaid: string;
  downPayment: string;
  buyout: string;
  disbursedAt: string | null;
  issuedAt: string;
  member: { memberNumber: string; fullNameEn: string; fullNameBn: string; fatherOrHusbandName: string; presentAddress: string; nid: string | null };
}

const bi = (k: TranslationKey) => `${translate("bn", k)} / ${translate("en", k)}`;

/** মালিকানা হস্তান্তর সনদ — A4 portrait, bilingual. */
export function TransferCertificate({ org, cert: c }: { org: PrintOrg; cert: Cert }) {
  const { t } = useLanguage();
  const totalPaid = money(c.downPayment).plus(money(c.totalPaid)).plus(money(c.buyout));
  const Row = ({ label, children }: { label: string; children: React.ReactNode }) => (
    <tr className="border-b border-stone-300"><th className="w-[40%] py-[2mm] pr-[3mm] text-left align-top font-semibold">{label}</th><td className="py-[2mm]">{children}</td></tr>
  );
  return (
    <main className="flex flex-col items-center gap-4 p-6 print:block print:p-0">
      <style>{"@page { size: A4 portrait; margin: 0; } @media print { html, body { background: #fff !important; } * { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }"}</style>
      <div className="flex w-[210mm] max-w-full items-center justify-between print:hidden">
        <h1 className="text-xl font-semibold text-blue-900">{t("leaseDesk.certificate")} · {c.leaseNumber}</h1>
        <button type="button" onClick={() => window.print()} className="min-h-10 rounded-md bg-blue-900 px-4 text-sm font-medium text-white hover:bg-blue-800">🖨 {t("actions.print")}</button>
      </div>
      <section className="h-[297mm] w-[210mm] bg-white p-[12mm] text-[3.6mm] text-black shadow-lg print:shadow-none">
        <div className="flex h-full flex-col border-[1.5mm] border-double border-emerald-800 p-[8mm]">
          <header className="text-center">
            <p className="text-[6mm] font-bold text-blue-900" lang="bn">{org.nameBn}</p>
            <p className="text-[4.4mm] font-semibold text-blue-900">{org.nameEn}</p>
            <p lang="bn">{org.addressBn}</p>
            <p lang="bn">ফোন: {toBengaliDigits(org.phone)} · রেজিঃ- {toBengaliDigits(org.regNo)}, সংশোধিত রেজিঃ- {toBengaliDigits(org.amendedRegNo)}</p>
            <p className="mx-auto mt-[5mm] inline-block border-y-2 border-emerald-800 px-[6mm] py-[1.5mm] text-[6mm] font-bold" lang="bn">{translate("bn", "leaseDesk.certTitle")}</p>
            <p className="text-[4.2mm] font-semibold uppercase tracking-[0.2em]">{translate("en", "leaseDesk.certTitle")}</p>
          </header>
          <p className="mt-[6mm] text-justify leading-relaxed" lang="bn">{translate("bn", "leaseDesk.certBody", { lease: c.leaseNumber })}</p>
          <p className="mt-[2mm] text-justify leading-relaxed">{translate("en", "leaseDesk.certBody", { lease: c.leaseNumber })}</p>
          <table className="mt-[5mm] w-full">
            <tbody>
              <Row label={bi("leaseDesk.holder")}>{c.member.fullNameEn} (<span lang="bn">{c.member.fullNameBn}</span>) · {translate("en", "receipt.memberNo")} <b className="font-mono">{c.member.memberNumber}</b></Row>
              <Row label={bi("schemes.fatherHusband")}>{c.member.fatherOrHusbandName}</Row>
              <Row label={bi("schemes.address")}>{c.member.presentAddress}</Row>
              {c.member.nid && <Row label="NID">{c.member.nid}</Row>}
              <Row label={bi("leaseDesk.asset")}>{c.assetName} ({translate("en", `leaseDesk.categories.${c.assetCategory}` as TranslationKey)})</Row>
              <Row label={bi("leaseDesk.serial")}><span className="font-mono">{c.serial ?? "—"}</span></Row>
              <Row label={bi("leaseDesk.registration")}><span className="font-mono">{c.registration ?? "—"}</span></Row>
              <Row label={bi("leaseDesk.vendor")}>{c.vendor ?? "—"}</Row>
              <Row label={bi("leaseDesk.cost")}><span className="font-mono">{formatBdt(c.assetCost, "en")}</span></Row>
              <Row label={bi("leaseDesk.paid")}><span className="font-mono">{formatBdt(totalPaid, "en")}</span> ({translate("en", "leaseDesk.down")} + rentals + {translate("en", "leaseDesk.buyout")})</Row>
              <Row label={bi("leaseDesk.lease")}><span className="font-mono">{c.leaseNumber}</span>{c.disbursedAt && <> · {formatDateBd(c.disbursedAt)}</>}</Row>
            </tbody>
          </table>
          <footer className="mt-auto grid grid-cols-3 gap-[8mm] text-center text-[3.4mm]">
            {(["leaseDesk.secretary", "leaseDesk.manager", "leaseDesk.president"] as const).map((k) => (
              <div key={k}><div className="h-[14mm]" /><p className="border-t border-black pt-[1mm]">{bi(k)}</p></div>
            ))}
          </footer>
          <p className="mt-[3mm] text-center text-[3mm] text-stone-600">{bi("leaseDesk.issued")}: {formatDateBd(c.issuedAt)}</p>
        </div>
      </section>
    </main>
  );
}
