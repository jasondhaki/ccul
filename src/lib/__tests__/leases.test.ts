import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { CHART_OF_ACCOUNTS } from "@/lib/chart-of-accounts";
import { prisma } from "@/lib/db";
import { businessToday, isoDate } from "@/lib/interest-calculator";
import { money } from "@/lib/money";
import { createReceipt, createReceiptSchema } from "@/modules/collections/service";
import { applyForLease, applyLeaseSchema, decideLease, disburseLease, disburseLeaseSchema, getLease, transferOwnership } from "@/modules/leases/service";
import type { SessionUser } from "@/types/auth";

const reachable = await prisma.$queryRaw`SELECT 1`.then(() => true).catch(() => false);
const tag = `${Date.now()}`.slice(-7);

describe.skipIf(!reachable)("asset lease (Ijara) lifecycle", () => {
  const today = businessToday();
  let manager: SessionUser;
  let memberId = "";
  let leaseId = "";
  const gl = async (code: string) => money((await prisma.glAccount.findUniqueOrThrow({ where: { code } })).currentBalance);
  const pay = (lines: { rowCode: "15"; subTypeKey: string; amount: string }[]) =>
    createReceipt(manager, createReceiptSchema.parse({
      idempotencyKey: randomUUID(), memberId, receiptDate: isoDate(today), paymentMode: "CASH",
      lineItems: lines.map((l) => ({ ...l, targetSubAccountId: leaseId })),
      expectedTotalAmount: lines.reduce((s, l) => s.plus(money(l.amount)), money(0)).toFixed(2),
    }));

  beforeAll(async () => {
    for (const a of CHART_OF_ACCOUNTS) await prisma.glAccount.upsert({ where: { code: a.code }, update: {}, create: a });
    await prisma.systemSetting.upsert({ where: { id: "default" }, update: { closedThroughDate: null }, create: { id: "default" } });
    const u = await prisma.user.create({ data: { username: `mgr_ls${tag}`, passwordHash: "x", fullNameEn: "M", role: "MANAGER" } });
    manager = { id: u.id, username: u.username, fullNameEn: "M", fullNameBn: null, role: "MANAGER", status: "ACTIVE", assignedAreaId: null, preferredLanguage: "en", tokenVersion: 1 };
    memberId = (await prisma.member.create({
      data: { memberNumber: `E${tag}`, fullNameEn: "Lease Member", fullNameBn: "সদস্য", fatherOrHusbandName: "F", motherName: "M", dateOfBirth: new Date("1980-01-01"), churchName: "C", presentAddress: "Dhaka", permanentAddress: "Dhaka", mobileNumber: "01711000000" },
    })).id;
  });

  it("runs apply → approve → down payment → disburse → rentals → buyout → ownership transfer", async () => {
    const applied = await applyForLease(manager, applyLeaseSchema.parse({
      memberId, assetName: "Industrial Sewing Machine", assetCategory: "COMMERCIAL_EQUIP", vendorName: "Dhaka Machines", serialOrChassisNo: "SN-1",
      assetCost: "30000", downPayment: "6000", totalMarkupProfit: "2400", totalRentals: 3, buyoutResidualAmount: "500",
    }));
    leaseId = applied.id;
    expect(applied).toMatchObject({ leaseNumber: `LS-E${tag}-01`, rentalAmount: "8800.00", totalLeaseValue: "26400.00" });
    await decideLease(manager, leaseId, { approve: true });

    const disb = () => disburseLease(manager, leaseId, disburseLeaseSchema.parse({ disbursementDate: isoDate(today), paymentMode: "BANK_TRANSFER", chequeOrRefNo: "CHQ9", idempotencyKey: randomUUID() }));
    await expect(disb()).rejects.toMatchObject({ code: "DOWN_PAYMENT_PENDING" });
    const recv0 = await gl("1050");
    await pay([{ rowCode: "15", subTypeKey: "LEASE_DOWN_PAYMENT", amount: "6000" }]);
    await disb();
    expect((await gl("1050")).minus(recv0).toString()).toBe("24000"); // cost 30000 − down 6000

    await expect(pay([{ rowCode: "15", subTypeKey: "LEASE_BUYOUT", amount: "500" }])).rejects.toMatchObject({ code: "BUYOUT_BEFORE_RENTALS" });
    await pay([{ rowCode: "15", subTypeKey: "LEASE_RENTAL", amount: "24000" }, { rowCode: "15", subTypeKey: "LEASE_PROFIT", amount: "2400" }]);
    let lease = await getLease(manager, leaseId);
    expect(lease.lifecycleStatus).toBe("SETTLED");
    expect(lease.paidRentalsCount).toBe(3);
    expect((await gl("1050")).minus(recv0).toString()).toBe("0");

    await expect(transferOwnership(manager, leaseId)).rejects.toMatchObject({ code: "BUYOUT_PENDING" });
    await pay([{ rowCode: "15", subTypeKey: "LEASE_BUYOUT", amount: "500" }]);
    await transferOwnership(manager, leaseId);
    lease = await getLease(manager, leaseId);
    expect(lease.ownershipStatus).toBe("TRANSFERRED_TO_MEMBER");
    expect(lease.transferCertIssuedAt).not.toBeNull();
    await expect(transferOwnership(manager, leaseId)).rejects.toMatchObject({ code: "INVALID_TRANSITION" });
  });
});
