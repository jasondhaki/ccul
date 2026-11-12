"use client";

import { useActionState } from "react";
import { loginAction, type LoginState } from "@/app/actions/auth";
import { useLanguage } from "@/components/language-provider";
import { LanguageToggle } from "@/components/language-toggle";

export function LoginForm({ callbackUrl }: { callbackUrl: string }) {
  const { t } = useLanguage();
  const [state, formAction, pending] = useActionState<LoginState, FormData>(loginAction, undefined);
  const input = "w-full rounded-md border border-stone-300 px-3 py-2 text-base focus:border-blue-900 focus:outline-none focus:ring-2 focus:ring-blue-900/30";

  return (
    <div className="w-full max-w-sm space-y-6 rounded-lg border bg-white p-6 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-blue-900">{t("org.shortName")}</p>
          <h1 className="text-xl font-semibold">{t("auth.title")}</h1>
        </div>
        <LanguageToggle />
      </div>
      <p className="text-sm text-stone-600">{t("org.name")}</p>

      <form action={formAction} className="space-y-4">
        <input type="hidden" name="callbackUrl" value={callbackUrl} />
        <div className="space-y-1">
          <label htmlFor="username" className="block text-sm font-medium">{t("auth.username")}</label>
          <input id="username" name="username" autoComplete="username" autoFocus required className={input} />
        </div>
        <div className="space-y-1">
          <label htmlFor="password" className="block text-sm font-medium">{t("auth.password")}</label>
          <input id="password" name="password" type="password" autoComplete="current-password" required className={input} />
        </div>
        {state?.error && (
          <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-800">
            {t(state.error === "inactive" ? "auth.accountSuspended" : "auth.invalidCredentials")}
          </p>
        )}
        <button
          type="submit"
          disabled={pending}
          className="w-full rounded-md bg-blue-900 px-4 py-2.5 font-medium text-white hover:bg-blue-800 disabled:opacity-60"
        >
          {pending ? t("auth.signingIn") : t("auth.signIn")}
        </button>
      </form>
      <p className="text-xs text-stone-500">{t("auth.sessionNote")}</p>
    </div>
  );
}
