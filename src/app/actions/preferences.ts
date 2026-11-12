"use server";

import { getSessionUser } from "@/auth";
import { prisma } from "@/lib/db";
import { parseLocale } from "@/lib/i18n";

/** Persists the [ EN | বাংলা ] choice for the signed-in staff member. No-op when signed out. */
export async function savePreferredLanguage(locale: string): Promise<void> {
  const user = await getSessionUser();
  if (!user) return;
  const lang = parseLocale(locale);
  if (lang === user.preferredLanguage) return;
  await prisma.user.update({ where: { id: user.id }, data: { preferredLanguage: lang } });
}
