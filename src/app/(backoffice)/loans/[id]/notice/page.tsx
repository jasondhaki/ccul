import { notFound, redirect } from "next/navigation";
import { getSessionUser } from "@/auth";
import { HttpError } from "@/lib/rbac";
import { getPrintOrg } from "@/modules/collections/queries";
import { getDefaulterNotice } from "@/modules/loans/service";
import { DefaulterNotice } from "./defaulter-notice";

export const metadata = { title: "তাগিদ পত্র — CMCCUL" };

export default async function DefaulterNoticePage({ params }: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  let notice;
  try {
    notice = await getDefaulterNotice(user, (await params).id);
  } catch (err) {
    if (err instanceof HttpError && err.statusCode === 404) notFound();
    throw err;
  }
  return <DefaulterNotice org={await getPrintOrg()} n={notice} />;
}
