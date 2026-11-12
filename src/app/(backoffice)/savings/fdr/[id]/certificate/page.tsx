import { notFound, redirect } from "next/navigation";
import { getSessionUser } from "@/auth";
import { HttpError } from "@/lib/rbac";
import { getPrintOrg } from "@/modules/collections/queries";
import { getFdrCertificate } from "@/modules/savings/schemes";
import { FdrCertificate } from "./fdr-certificate";

export const metadata = { title: "FDR Certificate — CMCCUL" };

export default async function FdrCertificatePage({ params }: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  let data;
  try {
    data = await getFdrCertificate(user, (await params).id);
  } catch (err) {
    if (err instanceof HttpError && err.statusCode === 404) notFound();
    throw err;
  }
  const { fdr } = data;
  return (
    <FdrCertificate
      org={await getPrintOrg()}
      cert={{
        accountNumber: fdr.accountNumber,
        principal: fdr.principalAmount.toFixed(2),
        rate: fdr.interestRate.toFixed(2),
        tenureMonths: fdr.tenureMonths,
        payoutMode: fdr.payoutMode,
        maturityAmount: fdr.maturityAmount.toFixed(2),
        startDate: fdr.startDate.toISOString(),
        maturityDate: fdr.maturityDate.toISOString(),
        status: fdr.status,
        totalInterest: data.totalInterest,
        periodicPayout: data.periodicPayout,
        funded: data.funded,
        depositReceiptNo: data.depositReceiptNo,
        member: {
          memberNumber: fdr.member.memberNumber,
          fullNameEn: fdr.member.fullNameEn,
          fullNameBn: fdr.member.fullNameBn,
          fatherOrHusbandName: fdr.member.fatherOrHusbandName,
          presentAddress: fdr.member.presentAddress,
          photoUrl: fdr.member.photoUrl,
          nominees: fdr.member.nominees.map((n) => ({ fullName: n.fullName, relationship: n.relationship, share: n.sharePercentage.toFixed(2) })),
        },
      }}
    />
  );
}
