import { getSessionUser } from "@/auth";
import { T } from "@/components/t";
import { SCHEME_WRITE_ROLES } from "@/modules/savings/schemes";
import { OpenFdrForm } from "./open-fdr-form";

export const metadata = { title: "Open FDR — CMCCUL" };

export default async function OpenFdrPage() {
  const user = await getSessionUser();
  if (!user || !(SCHEME_WRITE_ROLES as readonly string[]).includes(user.role)) {
    return <main className="p-6"><p role="alert" className="rounded-md bg-red-50 p-4 text-red-800"><T k="common.forbidden" /></p></main>;
  }
  return <OpenFdrForm />;
}
