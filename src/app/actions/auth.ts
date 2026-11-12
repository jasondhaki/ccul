"use server";

import { AuthError, CredentialsSignin } from "next-auth";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { signIn, signOut } from "@/auth";
import { prisma } from "@/lib/db";
import { LOCALE_COOKIE } from "@/lib/i18n";
import { LOGIN_PATH, safeCallbackUrl } from "@/lib/auth/routes";

export type LoginState = { error?: "invalid" | "inactive" } | undefined;

export async function loginAction(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const username = String(formData.get("username") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  try {
    await signIn("credentials", { username, password, redirect: false });
  } catch (err) {
    if (err instanceof CredentialsSignin) return { error: err.code === "inactive" ? "inactive" : "invalid" };
    if (err instanceof AuthError) return { error: "invalid" };
    throw err;
  }
  // Restore the staff member's saved language on every device they sign in from.
  const user = await prisma.user.findFirst({
    where: { OR: [{ username }, { email: { equals: username, mode: "insensitive" } }] },
    select: { preferredLanguage: true },
  });
  if (user) {
    (await cookies()).set(LOCALE_COOKIE, user.preferredLanguage, { path: "/", maxAge: 31536000, sameSite: "lax" });
  }
  redirect(safeCallbackUrl(formData.get("callbackUrl")?.toString()));
}

export async function logoutAction(): Promise<void> {
  await signOut({ redirectTo: LOGIN_PATH });
}
