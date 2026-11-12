import { getSessionUser } from "@/auth";
import { T } from "@/components/t";
import { listCredentials } from "@/modules/credentials/service";
import { VaultManager } from "./vault-manager";

export const metadata = { title: "Credentials Vault — CMCCUL" };
export const dynamic = "force-dynamic";

export default async function CredentialsVaultPage() {
  const user = await getSessionUser();
  if (user?.role !== "SUPER_ADMIN" && user?.role !== "MANAGER") {
    return (
      <main className="p-6">
        <p role="alert" className="rounded-md bg-red-50 p-4 text-red-800"><T k="vault.forbidden" /></p>
      </main>
    );
  }
  const credentials = await listCredentials(user);
  return (
    <main className="mx-auto max-w-7xl space-y-5 p-6">
      <VaultManager initial={credentials} isSuperAdmin={user.role === "SUPER_ADMIN"} />
    </main>
  );
}
