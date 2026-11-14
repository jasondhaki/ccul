import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import ExcelJS from "exceljs";
import { afterAll, describe, expect, it } from "vitest";
import { createEncryptedBackup, decryptBackup, selectBackupsToPrune } from "@/lib/backup";
import { prisma } from "@/lib/db";
import { buildExport } from "@/modules/exports/service";

const reachable = await prisma.$queryRaw`SELECT 1`.then(() => true).catch(() => false);
const canDump = reachable && Boolean(process.env.PG_DUMP_DOCKER_CONTAINER || process.env.PG_DUMP_BIN);

describe("backup retention", () => {
  const name = (day: string, t = "120000") => `cmccul-backup-${day}-${t}.sql.gz.enc`;

  it("keeps the newest backup of each of the last 30 days and of each of the last 12 months", () => {
    const files: string[] = [];
    for (let i = 0; i < 400; i++) {
      const day = new Date(Date.UTC(2026, 10, 12) - i * 86_400_000).toISOString().slice(0, 10);
      files.push(name(day));
      if (i === 0) files.push(name(day, "090000")); // a second, older backup the same day
    }
    files.push("notes.txt");
    const pruned = new Set(selectBackupsToPrune(files));
    const kept = files.filter((f) => f.endsWith(".enc") && !pruned.has(f));
    expect(pruned.has("notes.txt")).toBe(false);
    expect(pruned.has(name("2026-11-12", "090000"))).toBe(true);
    expect(kept).toContain(name("2026-10-14")); // 30th most recent day
    expect(pruned.has(name("2026-10-13"))).toBe(true); // October is represented by its newest (31 Oct, already a kept day)
    expect(kept).toContain(name("2026-09-30")); // month-end of September
    expect(pruned.has(name("2026-09-29"))).toBe(true);
    expect(kept).toContain(name("2025-12-31")); // 12th month
    expect(pruned.has(name("2025-11-30"))).toBe(true); // 13th month
    expect(kept.length).toBe(30 + 10); // 30 days (12 Nov…14 Oct) + month-ends Sep 2026…Dec 2025
  });
});

describe.skipIf(!canDump)("encrypted backup round-trip (pg_dump)", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cmccul-bk-"));
  const prev = process.env.BACKUP_STORAGE_DIR;
  process.env.BACKUP_STORAGE_DIR = dir;
  afterAll(() => {
    process.env.BACKUP_STORAGE_DIR = prev;
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("dumps, encrypts, decrypts to a valid pg_dump archive, and rejects a tampered file", async () => {
    const r = await createEncryptedBackup();
    expect(r.fileName).toMatch(/^cmccul-backup-\d{4}-\d{2}-\d{2}-\d{6}\.sql\.gz\.enc$/);
    const raw = fs.readFileSync(r.file);
    expect(raw.subarray(0, 8).toString("ascii")).toBe("CMCCULBK");
    expect(raw.includes(Buffer.from("PGDMP"))).toBe(false); // not plaintext

    const out = path.join(dir, "plain.dump");
    await decryptBackup(r.file, out);
    expect(fs.readFileSync(out).subarray(0, 5).toString("ascii")).toBe("PGDMP");

    const bad = path.join(dir, "tampered.enc");
    raw[100] = raw[100]! ^ 0xff;
    fs.writeFileSync(bad, raw);
    await expect(decryptBackup(bad, path.join(dir, "x.dump"))).rejects.toThrow();
    expect(fs.existsSync(path.join(dir, "x.dump"))).toBe(false);
  }, 120_000);
});

describe.skipIf(!reachable)("excel exports", () => {
  const load = async (kind: string, month?: string) => {
    const { fileName, buffer } = await buildExport(kind, { month });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer as unknown as ArrayBuffer);
    return { fileName, sheets: wb.worksheets.map((w) => w.name), wb };
  };

  it("builds the three registers", async () => {
    expect(await load("members")).toMatchObject({ fileName: "CMCCUL-Members-Shares.xlsx", sheets: ["Members"] });
    expect(await load("schemes")).toMatchObject({ fileName: "CMCCUL-DPS-CESS-FDR.xlsx", sheets: ["DPS", "CESS", "FDR"] });
    const loans = await load("loans");
    expect(loans.sheets).toEqual(["Loans"]);
    expect(loans.wb.worksheets[0]!.getRow(2).getCell(1).value).toBe("Account No");
  });

  it("builds the 5-sheet monthly ledger workbook and validates the month", async () => {
    const l = await load("ledger", "2026-11");
    expect(l.fileName).toBe("CMCCUL-Monthly-Ledger-2026-11.xlsx");
    expect(l.sheets).toEqual(["1 Daily Scroll", "2 Vouchers", "3 Trial Balance", "4 Income & Exp", "5 Balance Sheet"]);
    expect(String(l.wb.getWorksheet("3 Trial Balance")!.getCell(1, 1).value)).toContain("BALANCED");
    await expect(buildExport("ledger", { month: "2026-13" })).rejects.toMatchObject({ statusCode: 400 });
    await expect(buildExport("nope")).rejects.toMatchObject({ statusCode: 404 });
  });
});
