"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useLanguage } from "@/components/language-provider";
import { normalizeBengaliDigits } from "@/lib/formatters";
import type { TranslationKey } from "@/lib/i18n";

/** Edit / Delete buttons on the member profile header. Delete is PIN-gated and refused server-side for members with history. */
export function MemberActions({ id, memberNumber, canEdit, canDelete }: { id: string; memberNumber: string; canEdit: boolean; canDelete: boolean }) {
  const { t } = useLanguage();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const remove = async () => {
    setError(null);
    if (reason.trim().length < 5) return setError(t("validation.required"));
    setBusy(true);
    try {
      const res = await fetch(`/api/members/${id}`, { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ reason: reason.trim(), pin }) });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        const key = `memberEdit.errors.${body.error ?? ""}` as TranslationKey;
        const msg = t(key);
        setError(msg === key ? (body.message ?? t("terminal.errors.generic")) : msg);
        return;
      }
      router.push("/members");
      router.refresh();
    } catch {
      setError(t("terminal.errors.generic"));
    } finally {
      setBusy(false);
    }
  };

  if (!canEdit && !canDelete) return null;
  return (
    <>
      {canEdit && (
        <Link href={`/members/${id}/edit`} className="inline-flex min-h-10 items-center rounded-md border border-blue-900 px-4 text-sm font-medium text-blue-900 hover:bg-blue-50">
          ✏️ {t("actions.edit")}
        </Link>
      )}
      {canDelete && (
        <button type="button" onClick={() => setOpen(true)} className="min-h-10 rounded-md border border-rose-300 px-4 text-sm font-medium text-rose-700 hover:bg-rose-50">
          {t("actions.delete")}
        </button>
      )}
      {open && (
        <div role="dialog" aria-modal="true" aria-labelledby="del-title" className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-md space-y-3 rounded-lg bg-white p-5 shadow-xl">
            <h2 id="del-title" className="text-lg font-semibold text-rose-700">{t("memberEdit.deleteTitle")} {memberNumber}</h2>
            <p className="text-sm text-stone-700">{t("memberEdit.deleteWarning")}</p>
            <label className="block text-sm">
              {t("terminal.reason")}
              <textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} rows={2} autoFocus className="mt-1 w-full rounded border border-stone-300 p-2" />
            </label>
            <label className="block text-sm">
              {t("terminal.pin")}
              <input
                type="password"
                inputMode="numeric"
                autoComplete="off"
                maxLength={6}
                value={pin}
                onChange={(e) => setPin(normalizeBengaliDigits(e.target.value).replace(/\D/g, ""))}
                onKeyDown={(e) => e.key === "Enter" && void remove()}
                className="mt-1 w-full rounded border border-stone-300 p-2 font-mono tracking-[0.4em]"
              />
            </label>
            {error && <p role="alert" className="rounded bg-rose-50 p-2 text-sm text-rose-800">{error}</p>}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setOpen(false)} className="min-h-10 rounded-md border border-stone-300 px-4 text-sm">{t("actions.cancel")}</button>
              <button type="button" onClick={() => void remove()} disabled={busy || pin.length !== 6} className="min-h-10 rounded-md bg-rose-600 px-4 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-50">
                {busy ? t("terminal.saving") : t("memberEdit.deleteConfirm")}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
