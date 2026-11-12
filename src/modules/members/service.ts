import { Prisma } from "@prisma/client";
import { writeAudit } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { HttpError } from "@/lib/rbac";
import { deleteUploads, saveUpload } from "@/lib/storage";
import { memberEnrollmentSchema } from "@/lib/validations/kyc";
import type { RequestMeta } from "@/lib/http";
import type { SessionUser } from "@/types/auth";

export const MEMBER_WRITE_ROLES = ["SUPER_ADMIN", "MANAGER", "ACCOUNTANT"] as const;

export interface EnrollmentFiles {
  photo?: Blob | null;
  signature?: Blob | null;
}

const today = () => {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
};

/** Next free numeric member number (legacy "1042"-style numbering). Caller must hold the numbering lock. */
async function nextMemberNumber(tx: Prisma.TransactionClient): Promise<string> {
  const rows = await tx.$queryRaw<{ max: number | null }[]>`
    SELECT MAX(CAST("memberNumber" AS INTEGER)) AS max FROM "Member" WHERE "memberNumber" ~ '^[0-9]{1,9}$'`;
  return String((rows[0]?.max ?? 1000) + 1);
}

/**
 * POST /api/members — one transaction creates the Member, its 1–3 nominees (Σ = 100.00%),
 * the default Share account (SH-{no}) and General Savings account (GS-{no}), plus the audit row.
 * Photo/signature files are written first and removed again if the transaction fails.
 */
export async function enrollMember(actor: SessionUser, input: unknown, files: EnrollmentFiles, meta: RequestMeta) {
  const data = memberEnrollmentSchema.parse(input);
  const { nominees, ...member } = data;

  const photoUrl = files.photo ? await saveUpload("members/photos", "image", files.photo) : null;
  let signatureUrl: string | null = null;
  try {
    signatureUrl = files.signature ? await saveUpload("members/signatures", "image", files.signature) : null;
    return await prisma.$transaction(async (tx) => {
      // Serialise numbering so two counters enrolling at once never collide.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('member_number'))`;
      const memberNumber = member.memberNumber ?? (await nextMemberNumber(tx));

      const clash = await tx.member.findFirst({
        where: {
          OR: [{ memberNumber }, ...(member.passbookNumber ? [{ passbookNumber: member.passbookNumber }] : [])],
        },
        select: { memberNumber: true },
      });
      if (clash) {
        throw new HttpError(409, "DUPLICATE_MEMBER", clash.memberNumber === memberNumber ? `Member number ${memberNumber} already exists.` : "Passbook number is already in use.");
      }
      const accountClash = await tx.shareAccount.count({ where: { accountNumber: `SH-${memberNumber}` } }) +
        (await tx.savingsAccount.count({ where: { accountNumber: `GS-${memberNumber}` } }));
      if (accountClash) throw new HttpError(409, "DUPLICATE_ACCOUNT", `Account SH-/GS-${memberNumber} already exists.`);

      if (member.areaId && !(await tx.areaCenter.findFirst({ where: { id: member.areaId, isActive: true } }))) {
        throw new HttpError(400, "INVALID_AREA", "Selected area does not exist or is inactive.");
      }
      if (member.assignedOfficerId) {
        const officer = await tx.user.findFirst({ where: { id: member.assignedOfficerId, role: "FIELD_OFFICER", status: "ACTIVE" } });
        if (!officer) throw new HttpError(400, "INVALID_OFFICER", "Assigned officer must be an active Field Officer.");
      }
      const settings = await tx.systemSetting.findUnique({ where: { id: "default" }, select: { generalSavingsAnnualRate: true } });
      const admissionDate = member.admissionDate ?? today();

      const created = await tx.member.create({
        data: {
          ...member,
          memberNumber,
          admissionDate,
          photoUrl,
          signatureUrl,
          nominees: { create: nominees.map((n) => ({ ...n, sharePercentage: new Prisma.Decimal(n.sharePercentage) })) },
          shareAccount: { create: { accountNumber: `SH-${memberNumber}` } },
          savingsAccounts: {
            create: { accountNumber: `GS-${memberNumber}`, openedDate: admissionDate, interestRate: settings?.generalSavingsAnnualRate ?? new Prisma.Decimal("6.00") },
          },
        },
        select: { id: true, memberNumber: true, shareAccount: { select: { accountNumber: true } }, savingsAccounts: { select: { accountNumber: true } } },
      });

      await writeAudit(tx, {
        actor,
        action: "CREATE_MEMBER",
        entityType: "Member",
        entityId: created.id,
        after: { ...member, memberNumber, admissionDate, photoUrl, signatureUrl, nominees },
        ...meta,
      });
      return {
        id: created.id,
        memberNumber: created.memberNumber,
        shareAccountNumber: created.shareAccount?.accountNumber ?? null,
        savingsAccountNumber: created.savingsAccounts[0]?.accountNumber ?? null,
      };
    });
  } catch (err) {
    await deleteUploads([photoUrl, signatureUrl]);
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      throw new HttpError(409, "DUPLICATE_MEMBER", "Member number, passbook number or account number already exists.");
    }
    throw err;
  }
}

/**
 * Which member a stored file belongs to (photo, signature, nominee photo or CESS document),
 * so the file route can apply buildMemberScopeWhere before streaming it.
 */
export async function findFileOwnerMemberId(key: string): Promise<string | null> {
  const member = await prisma.member.findFirst({ where: { OR: [{ photoUrl: key }, { signatureUrl: key }] }, select: { id: true } });
  if (member) return member.id;
  const nominee = await prisma.nominee.findFirst({ where: { photoUrl: key }, select: { memberId: true } });
  if (nominee) return nominee.memberId;
  const term = await prisma.termDepositAccount.findFirst({ where: { birthCertOrSchoolDocUrl: key }, select: { memberId: true } });
  return term?.memberId ?? null;
}
