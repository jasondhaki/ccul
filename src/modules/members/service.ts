import { Prisma } from "@prisma/client";
import { z } from "zod";
import { writeAudit } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { HttpError } from "@/lib/rbac";
import { verifyStepUp } from "@/lib/step-up";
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

export const MEMBER_DELETE_ROLES = ["SUPER_ADMIN", "MANAGER"] as const;
export const MEMBER_STATUSES = ["ACTIVE", "INACTIVE", "SUSPENDED", "BLACKLISTED", "CLOSED", "DECEASED"] as const;

/** Same KYC rules as enrollment. The member number is fixed: SH-/GS- account numbers are built from it. */
export const memberUpdateSchema = memberEnrollmentSchema.omit({ memberNumber: true }).extend({
  status: z.enum(MEMBER_STATUSES, { error: "validation.required" }),
});

/**
 * PATCH /api/members/[id] — edits KYC details, status and member-level nominees (replaced as a set,
 * Σ = 100.00%). Account-specific nominees are untouched. New photo/signature files replace the old
 * ones, which are removed only after the transaction commits.
 */
export async function updateMember(actor: SessionUser, id: string, input: unknown, files: EnrollmentFiles, meta: RequestMeta) {
  const { nominees, status, ...data } = memberUpdateSchema.parse(input);
  const before = await prisma.member.findUnique({ where: { id }, include: { nominees: { where: { targetAccountNo: null } } } });
  if (!before) throw new HttpError(404, "NOT_FOUND", "Member not found.");

  const photoUrl = files.photo ? await saveUpload("members/photos", "image", files.photo) : null;
  let signatureUrl: string | null = null;
  try {
    signatureUrl = files.signature ? await saveUpload("members/signatures", "image", files.signature) : null;
    await prisma.$transaction(async (tx) => {
      if (data.passbookNumber && (await tx.member.findFirst({ where: { passbookNumber: data.passbookNumber, id: { not: id } }, select: { id: true } }))) {
        throw new HttpError(409, "DUPLICATE_MEMBER", "Passbook number is already in use.");
      }
      if (data.areaId && !(await tx.areaCenter.findFirst({ where: { id: data.areaId, isActive: true } }))) {
        throw new HttpError(400, "INVALID_AREA", "Selected area does not exist or is inactive.");
      }
      if (data.assignedOfficerId && data.assignedOfficerId !== before.assignedOfficerId) {
        const officer = await tx.user.findFirst({ where: { id: data.assignedOfficerId, role: "FIELD_OFFICER", status: "ACTIVE" } });
        if (!officer) throw new HttpError(400, "INVALID_OFFICER", "Assigned officer must be an active Field Officer.");
      }
      const closing = status === "CLOSED" || status === "DECEASED";
      await tx.member.update({
        where: { id },
        data: {
          ...data,
          // Optional fields cleared on the form must be cleared in the row too.
          passbookNumber: data.passbookNumber ?? null, birthPlace: data.birthPlace ?? null, profession: data.profession ?? null,
          workplaceAddress: data.workplaceAddress ?? null, secondaryPhone: data.secondaryPhone ?? null, email: data.email ?? null,
          bloodGroup: data.bloodGroup ?? null, notes: data.notes ?? null, areaId: data.areaId ?? null, assignedOfficerId: data.assignedOfficerId ?? null,
          admissionDate: data.admissionDate ?? before.admissionDate,
          status,
          closedDate: closing ? (before.closedDate ?? today()) : null,
          ...(photoUrl ? { photoUrl } : {}),
          ...(signatureUrl ? { signatureUrl } : {}),
        },
      });
      await tx.nominee.deleteMany({ where: { memberId: id, targetAccountNo: null } });
      await tx.nominee.createMany({ data: nominees.map((n) => ({ ...n, memberId: id, sharePercentage: new Prisma.Decimal(n.sharePercentage) })) });
      await writeAudit(tx, {
        actor,
        action: "UPDATE_MEMBER",
        entityType: "Member",
        entityId: id,
        before: { ...before, nominees: before.nominees.map(({ fullName, relationship, address, phone, nidOrBirthCert, sharePercentage }) => ({ fullName, relationship, address, phone, nidOrBirthCert, sharePercentage })) },
        after: { ...data, status, nominees, ...(photoUrl ? { photoUrl } : {}), ...(signatureUrl ? { signatureUrl } : {}) },
        ...meta,
      });
    });
  } catch (err) {
    await deleteUploads([photoUrl, signatureUrl]);
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") throw new HttpError(409, "DUPLICATE_MEMBER", "Passbook number is already in use.");
    throw err;
  }
  await deleteUploads([photoUrl && before.photoUrl, signatureUrl && before.signatureUrl]);
  return { id };
}

export const deleteMemberSchema = z.object({
  reason: z.string().trim().min(5, "validation.required").max(500),
  pin: z.string().min(1).max(200),
});

/**
 * DELETE /api/members/[id] — PIN-gated, and only for a member with NO financial history (e.g. a
 * duplicate or mistaken enrollment). Ledger rows are append-only, so a member who ever transacted
 * can only be marked CLOSED; the database's foreign keys back this check up.
 */
export async function deleteMember(actor: SessionUser, id: string, input: unknown, meta: RequestMeta) {
  const { reason, pin } = deleteMemberSchema.parse(input);
  const member = await prisma.member.findUnique({ where: { id }, include: { nominees: true, shareAccount: true, savingsAccounts: true } });
  if (!member) throw new HttpError(404, "NOT_FOUND", "Member not found.");
  await verifyStepUp(actor, pin, { allowPassword: false, entityType: "Member", entityId: id, ...meta });

  const hasHistory = () => new HttpError(409, "MEMBER_HAS_HISTORY", "This member has transactions or accounts on record and cannot be deleted. Edit the member and set the status to Closed instead.");
  try {
    await prisma.$transaction(async (tx) => {
      const w = { memberId: id };
      const counts = await Promise.all([
        tx.subLedgerTransaction.count({ where: w }), tx.collectionReceipt.count({ where: w }), tx.paymentVoucher.count({ where: w }),
        tx.journalLine.count({ where: w }), tx.loanAccount.count({ where: w }), tx.leaseAccount.count({ where: w }),
        tx.termDepositAccount.count({ where: w }), tx.fdrAccount.count({ where: w }), tx.collectionBatchItem.count({ where: w }),
        tx.loanGuarantor.count({ where: { guarantorMemberId: id } }),
      ]);
      const balances = [member.shareAccount?.totalBalance, ...member.savingsAccounts.map((s) => s.currentBalance)];
      if (counts.some((c) => c > 0) || balances.some((b) => b && !b.isZero())) throw hasHistory();

      await tx.shareAccount.deleteMany({ where: w });
      await tx.savingsAccount.deleteMany({ where: w }); // cascades its daily balance snapshots
      await tx.member.delete({ where: { id } }); // cascades nominees
      await writeAudit(tx, {
        actor,
        action: "DELETE_MEMBER",
        entityType: "Member",
        entityId: id,
        before: { ...member, nominees: member.nominees.map(({ fullName, relationship, sharePercentage }) => ({ fullName, relationship, sharePercentage })) },
        after: { reason },
        ...meta,
      });
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2003") throw hasHistory(); // a reference the count missed
    throw err;
  }
  await deleteUploads([member.photoUrl, member.signatureUrl, ...member.nominees.map((n) => n.photoUrl)]);
  return { id, memberNumber: member.memberNumber };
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
