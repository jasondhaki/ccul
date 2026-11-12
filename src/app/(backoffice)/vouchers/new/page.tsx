import { getSessionUser } from "@/auth";
import { T } from "@/components/t";
import { VOUCHER_ROLES } from "@/modules/vouchers/service";
import { VoucherForm } from "./voucher-form";

export const metadata = { title: "New Payment Voucher — CMCCUL" };

export default async function NewVoucherPage() {
  const user = await getSessionUser();
  if (!user || !(VOUCHER_ROLES as readonly string[]).includes(user.role)) {
    return <main className="p-6"><p role="alert" className="rounded-md bg-red-50 p-4 text-red-800"><T k="common.forbidden" /></p></main>;
  }
  return <VoucherForm />;
}
