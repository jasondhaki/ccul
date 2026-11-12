"use client";

import Link from "next/link";
import { useLanguage } from "@/components/language-provider";
import { formatDateBd } from "@/lib/formatters";
import type { ReviewBatchRow } from "@/modules/collections/batches";

export const BATCH_BADGE: Record<ReviewBatchRow["status"], string> = {
  OPEN: "bg-blue-100 text-blue-800",
  SUBMITTED: "bg-amber-100 text-amber-900",
  VERIFIED: "bg-green-100 text-green-800",
  DISCREPANCY: "bg-red-100 text-red-800",
};

export function BatchListPane({ rows, selectedId }: { rows: ReviewBatchRow[]; selectedId: string | null }) {
  const { t, locale, formatMoney } = useLanguage();
  const bn = locale === "bn";
  return (
    <section aria-label={t("batchDesk.pending")} className="space-y-2">
      <h2 className="text-sm font-semibold text-stone-700">{t("batchDesk.pending")}</h2>
      {rows.length === 0 && <p className="rounded-md border p-4 text-sm text-stone-600">{t("batchDesk.none")}</p>}
      <ul className="space-y-2">
        {rows.map((r) => (
          <li key={r.id}>
            <Link
              href={`/collections/batches?id=${r.id}`}
              aria-current={r.id === selectedId ? "true" : undefined}
              className={`block rounded-md border p-3 text-sm hover:bg-blue-50 ${r.id === selectedId ? "border-blue-700 bg-blue-50" : "bg-white"}`}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="font-medium">{bn && r.officerBn ? r.officerBn : r.officerEn}</div>
                  <div className="text-xs text-stone-600">{(bn ? r.areaBn : r.areaEn) ?? "—"} · {formatDateBd(r.collectionDate, locale)}</div>
                </div>
                <span className={`rounded-full px-2 py-0.5 text-xs ${BATCH_BADGE[r.status]}`}>{t(`status.${r.status}`)}</span>
              </div>
              <div className="mt-1 flex justify-between text-xs text-stone-600">
                <span className="font-mono">{r.batchNumber}</span>
                <span>{t("batchDesk.items", { count: r.itemCount })}</span>
              </div>
              <div className="mt-1 text-right font-semibold">{formatMoney(r.totalExpectedCash)}</div>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
