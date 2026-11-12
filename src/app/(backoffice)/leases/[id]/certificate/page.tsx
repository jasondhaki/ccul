import { notFound, redirect } from "next/navigation";
import { getSessionUser } from "@/auth";
import { HttpError } from "@/lib/rbac";
import { getPrintOrg } from "@/modules/collections/queries";
import { getLease } from "@/modules/leases/service";
import { TransferCertificate } from "./transfer-certificate";

export const metadata = { title: "Ownership Transfer Certificate — CMCCUL" };

export default async function LeaseCertificatePage({ params }: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  let lease;
  try {
    lease = await getLease(user, (await params).id);
  } catch (err) {
    if (err instanceof HttpError && err.statusCode === 404) notFound();
    throw err;
  }
  // The certificate exists only once ownership has actually transferred.
  if (lease.ownershipStatus !== "TRANSFERRED_TO_MEMBER" || !lease.transferCertIssuedAt) notFound();
  return (
    <TransferCertificate
      org={await getPrintOrg()}
      cert={{
        leaseNumber: lease.leaseNumber, assetName: lease.assetName, assetCategory: lease.assetCategory, serial: lease.serialOrChassisNo, registration: lease.registrationNo, vendor: lease.vendorName,
        assetCost: lease.assetCost.toFixed(2), totalPaid: lease.totalPaid.toFixed(2), downPayment: lease.downPayment.toFixed(2), buyout: lease.buyoutResidualAmount.toFixed(2),
        disbursedAt: lease.disbursedAt?.toISOString() ?? null, issuedAt: lease.transferCertIssuedAt.toISOString(),
        member: { memberNumber: lease.member.memberNumber, fullNameEn: lease.member.fullNameEn, fullNameBn: lease.member.fullNameBn, fatherOrHusbandName: lease.member.fatherOrHusbandName, presentAddress: lease.member.presentAddress, nid: lease.member.nidOrBirthCertNo },
      }}
    />
  );
}
