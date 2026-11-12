"use client";

import { useLanguage } from "@/components/language-provider";
import type { PrintOrg } from "@/components/receipt-print";
import { formatBdt, formatDateBd, toBengaliDigits } from "@/lib/formatters";

interface Notice {
  eligible: boolean;
  accountNumber: string;
  missedMonths: number;
  principalOutstanding: string;
  disbursementDate: string | null;
  oldestDueDate: string | null;
  overduePrincipal: string;
  overdueInterest: string;
  unpaidFine: string;
  totalDue: string;
  totalInWords: { en: string; bn: string };
  issueDate: string;
  deadline: string;
  member: { memberNumber: string; fullNameBn: string; fullNameEn: string; fatherOrHusbandName: string; presentAddress: string; mobileNumber: string };
  guarantors: { guarantorName: string; guarantorPhone: string; guarantorAddress: string | null }[];
}

const bnd = (s: string | number) => toBengaliDigits(String(s));
const tk = (s: string) => formatBdt(s, "bn");
const dt = (s: string) => formatDateBd(s, "bn");

/** তাগিদ পত্র — A4 portrait, formal Bengali regardless of the UI language (it is posted to the member). */
export function DefaulterNotice({ org, n }: { org: PrintOrg; n: Notice }) {
  const { t } = useLanguage();
  if (!n.eligible) {
    return <main className="p-6"><p role="alert" className="rounded-md bg-amber-50 p-4 text-amber-800">{t("loanDesk.noticeNotEligible")}</p></main>;
  }
  const refNo = `CMCCUL/তাগিদ/${n.accountNumber}/${n.issueDate.slice(0, 7)}`;
  const Row = ({ label, value, strong }: { label: string; value: string; strong?: boolean }) => (
    <tr className="border-b border-stone-300">
      <td className="py-[1.6mm]">{label}</td>
      <td className={`py-[1.6mm] text-right font-mono tabular-nums ${strong ? "font-bold" : ""}`}>{value}</td>
    </tr>
  );

  return (
    <main className="flex flex-col items-center gap-4 p-6 print:block print:p-0">
      <style>{"@page { size: A4 portrait; margin: 0; } @media print { html, body { background: #fff !important; } }"}</style>
      <div className="flex w-[210mm] max-w-full items-center justify-between print:hidden">
        <h1 className="text-xl font-semibold text-blue-900">{t("actions.printDefaulterNotice")} · {n.accountNumber}</h1>
        <button type="button" onClick={() => window.print()} className="min-h-10 rounded-md bg-blue-900 px-4 text-sm font-medium text-white hover:bg-blue-800">🖨 {t("actions.print")}</button>
      </div>

      <section lang="bn" className="h-[297mm] w-[210mm] bg-white p-[18mm] text-[3.7mm] leading-relaxed text-black shadow-lg print:shadow-none">
        <header className="border-b-2 border-blue-900 pb-[3mm] text-center">
          <p className="text-[5.4mm] font-bold text-blue-900">{org.nameBn}</p>
          <p className="text-[3.2mm]">{org.addressBn}</p>
          <p className="text-[3.2mm]">ফোন: {bnd(org.phone)} · নিবন্ধন নং: {bnd(org.regNo)} (সংশোধিত: {bnd(org.amendedRegNo)})</p>
        </header>

        <div className="mt-[4mm] flex justify-between text-[3.3mm]">
          <p>সূত্র: {bnd(refNo)}</p>
          <p>তারিখ: {dt(n.issueDate)}</p>
        </div>

        <h2 className="mt-[5mm] text-center text-[5mm] font-bold underline underline-offset-4">তাগিদ পত্র</h2>

        <div className="mt-[4mm]">
          <p>বরাবর,</p>
          <p className="font-semibold">{n.member.fullNameBn}</p>
          <p>পিতা/স্বামী: {n.member.fatherOrHusbandName}</p>
          <p>সদস্য নং: {bnd(n.member.memberNumber)} · মোবাইল: {bnd(n.member.mobileNumber)}</p>
          <p>ঠিকানা: {n.member.presentAddress}</p>
        </div>

        <p className="mt-[4mm] font-semibold">বিষয়: ঋণ হিসাব নং {bnd(n.accountNumber)}-এর বকেয়া কিস্তি পরিশোধের জন্য তাগিদ।</p>

        <p className="mt-[3mm] text-justify">
          জনাব/জনাবা, অত্যন্ত দুঃখের সাথে জানানো যাচ্ছে যে, আপনি {org.nameBn} হতে
          {n.disbursementDate ? ` ${dt(n.disbursementDate)} তারিখে` : ""} গৃহীত ঋণ হিসাব নং {bnd(n.accountNumber)}-এর
          {n.oldestDueDate ? ` ${dt(n.oldestDueDate)} তারিখ হতে` : ""} পরপর {bnd(n.missedMonths)} মাসের কিস্তি পরিশোধ করেননি। ফলে সমিতির উপ-আইন অনুযায়ী
          আপনার হিসাবটি <strong>খেলাপি</strong> হিসেবে চিহ্নিত হয়েছে। অদ্য পর্যন্ত আপনার নিকট পাওনার বিবরণ নিম্নরূপ:
        </p>

        <table className="mt-[3mm] w-full border-collapse">
          <tbody>
            <Row label="বকেয়া আসল (কোড ০২)" value={tk(n.overduePrincipal)} />
            <Row label="বকেয়া সুদ / সেবা মূল্য (কোড ০৩)" value={tk(n.overdueInterest)} />
            <Row label="অপরিশোধিত জরিমানা (কোড ০৬)" value={tk(n.unpaidFine)} />
            <Row label="সর্বমোট বকেয়া" value={tk(n.totalDue)} strong />
            <Row label="অবশিষ্ট মোট আসল ঋণ" value={tk(n.principalOutstanding)} />
          </tbody>
        </table>
        <p className="mt-[1.5mm] text-[3.3mm]">কথায়: {n.totalInWords.bn}</p>

        <p className="mt-[3mm] text-justify">
          অতএব, এই পত্র প্রাপ্তির <strong>১৫ (পনের) দিনের মধ্যে</strong> অর্থাৎ আগামী <strong>{dt(n.deadline)}</strong> তারিখের মধ্যে উল্লিখিত সমুদয় বকেয়া
          সমিতির কার্যালয়ে জমা প্রদানের জন্য আপনাকে বিশেষভাবে অনুরোধ করা হলো। অন্যথায় সমিতির উপ-আইন অনুযায়ী আপনার ও আপনার জামিনদারগণের জামানতকৃত
          শেয়ার/সঞ্চয় হতে পাওনা সমন্বয়সহ প্রয়োজনীয় আইনানুগ ব্যবস্থা গ্রহণ করা হবে।
        </p>
        <p className="mt-[3mm]">ইতিমধ্যে পরিশোধ করে থাকলে এই পত্রটি উপেক্ষা করার অনুরোধ রইল।</p>

        <div className="mt-[16mm] grid grid-cols-2 gap-[20mm] text-center text-[3.3mm]">
          <p className="border-t border-black pt-[1mm]">ব্যবস্থাপক</p>
          <p className="border-t border-black pt-[1mm]">সভাপতি / সম্পাদক</p>
        </div>

        {n.guarantors.length > 0 && (
          <div className="mt-[8mm] text-[3.2mm]">
            <p className="font-semibold">অনুলিপি (জ্ঞাতার্থে ও প্রয়োজনীয় ব্যবস্থা গ্রহণের জন্য):</p>
            <ol className="list-decimal pl-[6mm]">
              {n.guarantors.map((g, i) => (
                <li key={i}>জামিনদার: {g.guarantorName}, মোবাইল: {bnd(g.guarantorPhone)}{g.guarantorAddress ? `, ${g.guarantorAddress}` : ""}</li>
              ))}
              <li>অফিস নথি।</li>
            </ol>
          </div>
        )}
      </section>
    </main>
  );
}
