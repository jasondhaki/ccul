import { notFound } from "next/navigation";
import { getSessionUser } from "@/auth";
import { T } from "@/components/t";
import { prisma } from "@/lib/db";
import { formatDateBd } from "@/lib/formatters";
import { enrollmentFormOptions } from "@/modules/members/queries";
import { MEMBER_WRITE_ROLES } from "@/modules/members/service";
import { EnrollmentForm, type Fields } from "../../new/enrollment-form";

export const metadata = { title: "Edit Member — CMCCUL" };

export default async function EditMemberPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user || !(MEMBER_WRITE_ROLES as readonly string[]).includes(user.role)) {
    return (
      <main className="p-6">
        <p role="alert" className="rounded-md bg-red-50 p-4 text-red-800"><T k="common.forbidden" /></p>
      </main>
    );
  }
  const m = await prisma.member.findUnique({
    where: { id: (await params).id },
    include: { nominees: { where: { targetAccountNo: null }, orderBy: { sharePercentage: "desc" } } },
  });
  if (!m) notFound();
  const { areas, officers, churchNames } = await enrollmentFormOptions();

  const fields: Fields = {
    memberNumber: m.memberNumber, passbookNumber: m.passbookNumber ?? "", fullNameEn: m.fullNameEn, fullNameBn: m.fullNameBn,
    fatherOrHusbandName: m.fatherOrHusbandName, motherName: m.motherName, dateOfBirth: formatDateBd(m.dateOfBirth), gender: m.gender,
    bloodGroup: m.bloodGroup ?? "", nidOrBirthCertNo: m.nidOrBirthCertNo ?? "", birthPlace: m.birthPlace ?? "", profession: m.profession ?? "",
    mobileNumber: m.mobileNumber, secondaryPhone: m.secondaryPhone ?? "", email: m.email ?? "", presentAddress: m.presentAddress,
    permanentAddress: m.permanentAddress, workplaceAddress: m.workplaceAddress ?? "", areaId: m.areaId ?? "", churchName: m.churchName,
    assignedOfficerId: m.assignedOfficerId ?? "", admissionDate: formatDateBd(m.admissionDate), notes: m.notes ?? "",
  };
  const nominees = m.nominees.map((n) => ({
    fullName: n.fullName, relationship: n.relationship, address: n.address, phone: n.phone ?? "", nidOrBirthCert: n.nidOrBirthCert ?? "", sharePercentage: n.sharePercentage.toFixed(2),
  }));

  return (
    <main className="mx-auto max-w-5xl space-y-5 p-6">
      <h1 className="text-xl font-semibold text-blue-900"><T k="memberEdit.title" /> — {m.memberNumber} · {m.fullNameEn}</h1>
      <EnrollmentForm
        areas={areas}
        officers={officers}
        churchNames={churchNames}
        edit={{ id: m.id, fields, nominees, status: m.status, hasPhoto: !!m.photoUrl, hasSignature: !!m.signatureUrl }}
      />
    </main>
  );
}
