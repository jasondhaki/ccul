import { getSessionUser } from "@/auth";
import { getMyBatches } from "@/modules/collections/field";
import { BatchList } from "./batch-list";

export const metadata = { title: "My Batch — CMCCUL" };

export default async function MyBatchPage() {
  const user = await getSessionUser();
  if (!user) return null; // layout redirects
  return <BatchList batches={await getMyBatches(user)} />;
}
