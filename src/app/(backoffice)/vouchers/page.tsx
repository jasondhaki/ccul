import { redirect } from "next/navigation";
import { getSessionUser } from "@/auth";
import { T } from "@/components/t";
import { addDays, businessToday, toDateOnly } from "@/lib/interest-calculator";
import { listVouchers, VOUCHER_ROLES } from "@/modules/vouchers/service";
import type { Jsonify } from "@/types/json";
import { VoucherList } from "./voucher-list";

export const metadata = { title: "Withdrawals & Vouchers — CMCCUL" };

export default async function VouchersPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  const canView = ([...VOUCHER_ROLES, "AUDITOR"] as string[]).includes(user.role);
  if (!canView) return <main className="p-6"><p role="alert" className="rounded-md bg-red-50 p-4 text-red-800"><T k="common.forbidden" /></p></main>;
  const sp = await searchParams;
  const iso = /^\d{4}-\d{2}-\d{2}$/;
  const to = sp.to && iso.test(sp.to) ? toDateOnly(sp.to) : businessToday();
  const from = sp.from && iso.test(sp.from) ? toDateOnly(sp.from) : addDays(to, -7);
  const vouchers = await listVouchers(from, to);
  return (
    <VoucherList
      vouchers={JSON.parse(JSON.stringify(vouchers)) as Jsonify<typeof vouchers>}
      from={from.toISOString().slice(0, 10)}
      to={to.toISOString().slice(0, 10)}
      canCreate={(VOUCHER_ROLES as readonly string[]).includes(user.role)}
    />
  );
}
