import { redirect } from "next/navigation";
import { getSessionUser } from "@/auth";
import { T } from "@/components/t";
import { HttpError } from "@/lib/rbac";
import { getPrintOrg } from "@/modules/collections/queries";
import { FIELD_SHEET_ROLES, getFieldCollectionSheet, listFieldOfficers } from "@/modules/collections/field";
import { FieldSheet } from "./field-sheet";

export const metadata = { title: "দৈনিক মাঠ আদায় শীট — CMCCUL" };

export default async function FieldSheetPage({ searchParams }: { searchParams: Promise<{ officer?: string }> }) {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  if (!(FIELD_SHEET_ROLES as readonly string[]).includes(user.role)) {
    return <main className="p-6"><p role="alert" className="rounded-md bg-red-50 p-4 text-red-800"><T k="common.forbidden" /></p></main>;
  }
  const { officer } = await searchParams;
  const officers = await listFieldOfficers();
  let sheet = null;
  if (officer) {
    try {
      sheet = await getFieldCollectionSheet(officer);
    } catch (err) {
      if (!(err instanceof HttpError) || err.statusCode !== 404) throw err;
    }
  }
  return <FieldSheet officers={officers} sheet={sheet} org={await getPrintOrg()} />;
}
