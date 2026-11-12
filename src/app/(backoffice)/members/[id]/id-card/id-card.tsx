"use client";

import { QRCodeSVG } from "qrcode.react";
import { useLanguage } from "@/components/language-provider";
import { toBengaliDigits } from "@/lib/formatters";

interface Props {
  member: {
    memberNumber: string;
    fullNameEn: string;
    fullNameBn: string;
    churchName: string;
    bloodGroup: string | null;
    photoUrl: string | null;
    signatureUrl: string | null;
    presentAddress: string;
    emergencyPhone: string;
    admissionDate: string;
  };
  org: { nameEn: string; nameBn: string; addressEn: string; addressBn: string; phone: string; regNo: string };
}

/**
 * CR80 (85.6 × 54 mm) front + back. Each side is its own printed page; @page removes margins.
 * The QR encodes `CMCCUL:M:{memberNo}` so the receipt terminal's Member No field can be scanned.
 */
export function IdCard({ member: m, org }: Props) {
  const { t, locale } = useLanguage();
  const bn = locale === "bn";
  const d = (s: string) => (bn ? toBengaliDigits(s) : s);

  return (
    <main className="flex flex-col items-center gap-6 p-6 print:block print:p-0">
      <style>{`
        @page { size: 85.6mm 54mm; margin: 0; }
        @media print {
          html, body { background: #fff !important; }
          .cr80 { box-shadow: none !important; border: none !important; break-after: page; margin: 0 !important; }
          .cr80:last-child { break-after: auto; }
          * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
        }
      `}</style>

      <div className="flex w-full max-w-3xl items-center justify-between print:hidden">
        <h1 className="text-xl font-semibold text-blue-900">{t("idCard.title")}</h1>
        <button type="button" onClick={() => window.print()} className="min-h-10 rounded-md bg-blue-900 px-4 text-sm font-medium text-white hover:bg-blue-800">🖨 {t("actions.print")}</button>
      </div>
      <p className="text-sm text-stone-600 print:hidden">{t("idCard.printHint")}</p>

      {/* FRONT */}
      <section className="cr80 relative flex h-[54mm] w-[85.6mm] flex-col overflow-hidden rounded-[3mm] border bg-white text-black shadow-lg" aria-label={t("idCard.front")}>
        <header className="flex items-center gap-[1.5mm] bg-blue-900 px-[2.5mm] py-[1.2mm] text-white">
          <span className="flex size-[6mm] shrink-0 items-center justify-center rounded-full bg-white text-[2.4mm] font-bold text-blue-900">✝</span>
          <div className="min-w-0 leading-tight">
            <p className="truncate text-[2.3mm] font-semibold" lang="bn">{org.nameBn}</p>
            <p className="truncate text-[1.8mm]">{org.nameEn}</p>
          </div>
        </header>
        <div className="flex flex-1 gap-[2.5mm] px-[2.5mm] pt-[1.8mm]">
          <div className="flex w-[19mm] shrink-0 flex-col items-center">
            {m.photoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element -- authenticated private file
              <img src={`/api/files/${m.photoUrl}`} alt="" className="h-[24mm] w-[19mm] rounded-[0.8mm] border object-cover" />
            ) : (
              <div className="h-[24mm] w-[19mm] rounded-[0.8mm] border bg-stone-100" />
            )}
          </div>
          <div className="min-w-0 flex-1 space-y-[0.6mm] text-[2.3mm] leading-tight">
            <p className="text-[3mm] font-bold" lang="bn">{m.fullNameBn}</p>
            <p className="text-[2.6mm] font-semibold">{m.fullNameEn}</p>
            <p>সদস্য নং / Member No: <b className="font-mono text-[2.8mm]">{d(m.memberNumber)}</b></p>
            <p className="truncate">মণ্ডলী / Parish: {m.churchName}</p>
            <p>রক্তের গ্রুপ / Blood: <b>{m.bloodGroup ?? "—"}</b></p>
          </div>
        </div>
        <footer className="flex items-end justify-between px-[2.5mm] pb-[1.5mm] text-[1.7mm]">
          <div className="text-center">
            {m.signatureUrl ? (
              // eslint-disable-next-line @next/next/no-img-element -- authenticated private file
              <img src={`/api/files/${m.signatureUrl}`} alt="" className="mx-auto h-[5mm] max-w-[24mm] object-contain" />
            ) : (
              <div className="h-[5mm]" />
            )}
            <p className="border-t border-black px-[1mm]">{t("idCard.memberSignature")}</p>
          </div>
          <div className="text-center">
            <div className="h-[5mm]" />
            <p className="border-t border-black px-[1mm]">{t("idCard.authorizedSignature")}</p>
          </div>
        </footer>
      </section>

      {/* BACK */}
      <section className="cr80 flex h-[54mm] w-[85.6mm] flex-col overflow-hidden rounded-[3mm] border bg-white px-[3mm] py-[2.5mm] text-black shadow-lg" aria-label={t("idCard.back")}>
        <div className="flex flex-1 gap-[3mm]">
          <div className="min-w-0 flex-1 space-y-[1mm] text-[2.2mm] leading-snug">
            <p><b>{t("member.presentAddress")}:</b> {m.presentAddress}</p>
            <p><b>{t("idCard.emergencyPhone")}:</b> <span className="font-mono">{d(m.emergencyPhone)}</span></p>
            <p><b>{t("member.admissionDate")}:</b> <span className="font-mono">{d(m.admissionDate.slice(8, 10) + "-" + m.admissionDate.slice(5, 7) + "-" + m.admissionDate.slice(0, 4))}</span></p>
          </div>
          <div className="flex shrink-0 flex-col items-center">
            <QRCodeSVG value={`CMCCUL:M:${m.memberNumber}`} size={80} level="M" style={{ width: "19mm", height: "19mm" }} />
            <p className="mt-[0.5mm] font-mono text-[1.8mm]">{m.memberNumber}</p>
          </div>
        </div>
        <p className="border-t pt-[1mm] text-center text-[1.9mm] leading-tight">
          {t("idCard.returnNotice", { address: bn ? org.addressBn : org.addressEn, phone: d(org.phone) })}
        </p>
        <p className="text-center text-[1.6mm] text-stone-600">Reg No: {org.regNo}</p>
      </section>
    </main>
  );
}
