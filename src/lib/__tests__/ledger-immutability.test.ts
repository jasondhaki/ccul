import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";

// Integration test against the real Postgres in DATABASE_URL.
// Verifies the 0001_immutable_ledger_triggers migration at the database level.
const tag = `T${Date.now()}`;
let userId = "";
let entryId = "";
let receiptId = "";

const reachable = await prisma.$queryRaw`SELECT 1`.then(() => true).catch(() => false);

describe.skipIf(!reachable)("immutable ledger triggers", () => {
  beforeAll(async () => {
    await prisma.glAccount.upsert({
      where: { code: "1010" },
      update: {},
      create: { code: "1010", nameEn: "Cash in Hand (Main Vault)", nameBn: "হাতে নগদ (ক্যাশ তহবিল)", category: "ASSET" },
    });
    await prisma.glAccount.upsert({
      where: { code: "2010" },
      update: {},
      create: { code: "2010", nameEn: "Member Share Capital", nameBn: "সদস্য শেয়ার মূলধন", category: "LIABILITY" },
    });
    const user = await prisma.user.create({
      data: { username: `u_${tag}`, passwordHash: "x", fullNameEn: "Test Teller", role: "TELLER" },
    });
    userId = user.id;
    const member = await prisma.member.create({
      data: {
        memberNumber: `M-${tag}`, fullNameEn: "Test Member", fullNameBn: "পরীক্ষা সদস্য",
        fatherOrHusbandName: "F", motherName: "M", dateOfBirth: new Date("1990-01-01"),
        churchName: "Tejgaon", presentAddress: "Dhaka", permanentAddress: "Dhaka", mobileNumber: "01731402777",
      },
    });
    const entry = await prisma.journalEntry.create({
      data: {
        entryNumber: `JV-${tag}`, entryDate: new Date("2026-11-12"), referenceType: "COLLECTION_RECEIPT",
        narration: "test", totalDebit: "100.00", totalCredit: "100.00", createdById: userId,
        lines: {
          create: [
            { glAccountCode: "1010", debit: "100.00" },
            { glAccountCode: "2010", credit: "100.00" },
          ],
        },
      },
    });
    entryId = entry.id;
    const receipt = await prisma.collectionReceipt.create({
      data: {
        idempotencyKey: `idem-${tag}`, receiptNumber: `R-${tag}`, scrollNumber: Math.floor(Math.random() * 1e6),
        receiptDate: new Date("2026-11-12"), memberId: member.id, totalAmount: "100.00",
        amountInWordsEn: "One Hundred Taka Only", amountInWordsBn: "একশত টাকা মাত্র", collectorId: userId,
      },
    });
    receiptId = receipt.id;
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("blocks DELETE on JournalEntry", async () => {
    await expect(prisma.journalEntry.delete({ where: { id: entryId } })).rejects.toThrow(/IMMUTABLE_LEDGER_VIOLATION/);
  });

  it("blocks DELETE on CollectionReceipt", async () => {
    await expect(prisma.collectionReceipt.delete({ where: { id: receiptId } })).rejects.toThrow(/IMMUTABLE_LEDGER_VIOLATION/);
  });

  it("blocks any UPDATE on JournalLine", async () => {
    await expect(
      prisma.journalLine.updateMany({ where: { journalEntryId: entryId }, data: { debit: "999.00" } }),
    ).rejects.toThrow(/IMMUTABLE_LEDGER_VIOLATION/);
  });

  it("blocks amount mutation on a CollectionReceipt", async () => {
    await expect(
      prisma.collectionReceipt.update({ where: { id: receiptId }, data: { totalAmount: "1.00" } }),
    ).rejects.toThrow(/IMMUTABLE_LEDGER_VIOLATION/);
  });

  it("rejects an unbalanced JournalEntry", async () => {
    await expect(
      prisma.journalEntry.create({
        data: {
          entryNumber: `JV-BAD-${tag}`, entryDate: new Date("2026-11-12"), referenceType: "MANUAL_JV",
          narration: "bad", totalDebit: "100.00", totalCredit: "99.99", createdById: userId,
        },
      }),
    ).rejects.toThrow(/chk_journal_balanced/);
  });

  it("allows the reversal workflow, then freezes the reversed row", async () => {
    await prisma.collectionReceipt.update({
      where: { id: receiptId },
      data: { status: "REVERSED", reversedReason: "Teller error", reversedById: userId, reversedAt: new Date() },
    });
    await expect(
      prisma.collectionReceipt.update({ where: { id: receiptId }, data: { status: "POSTED" } }),
    ).rejects.toThrow(/already reversed/);
  });
});
