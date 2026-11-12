import { LoginForm } from "./login-form";

export const metadata = { title: "Staff Login — CMCCUL" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ callbackUrl?: string }> }) {
  const { callbackUrl } = await searchParams;
  return (
    <main className="flex min-h-screen items-center justify-center bg-stone-50 p-4">
      <LoginForm callbackUrl={callbackUrl ?? "/"} />
    </main>
  );
}
