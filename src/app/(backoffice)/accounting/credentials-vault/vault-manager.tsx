"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import type { CredentialCategory } from "@prisma/client";
import { useLanguage } from "@/components/language-provider";
import { normalizeBengaliDigits, toBengaliDigits } from "@/lib/formatters";
import { cn } from "@/lib/utils";
import type { AccessLogEntry, MaskedCredential } from "@/modules/credentials/service";

const CATEGORIES: CredentialCategory[] = ["BANKING", "MFS_MERCHANT", "SMS_GATEWAY", "GOVT_PORTAL", "SERVER_IT", "SOCIAL_MEDIA", "OTHER"];
const REMASK_SECONDS = 30;
const input = "w-full rounded-md border border-stone-300 px-3 py-2 focus:border-blue-900 focus:outline-none focus:ring-2 focus:ring-blue-900/30";
const btn = "min-h-9 rounded-md px-3 text-sm font-medium disabled:opacity-50";

type Modal =
  | { kind: "reveal"; cred: MaskedCredential }
  | { kind: "rotate"; cred: MaskedCredential }
  | { kind: "delete"; cred: MaskedCredential }
  | { kind: "create" };

async function call(url: string, method: string, body?: unknown) {
  const res = await fetch(url, {
    method,
    cache: "no-store",
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = res.status === 204 ? {} : await res.json().catch(() => ({}));
  if (!res.ok) {
    const issues = (data as { issues?: { path: string; message: string }[] }).issues;
    throw new Error(issues?.map((i) => `${i.path}: ${i.message}`).join(" · ") || (data as { message?: string }).message || `HTTP ${res.status}`);
  }
  return data as Record<string, unknown>;
}

export function VaultManager({ initial, isSuperAdmin }: { initial: MaskedCredential[]; isSuperAdmin: boolean }) {
  const { t, locale } = useLanguage();
  const router = useRouter();
  const [filter, setFilter] = useState<CredentialCategory | "ALL">("ALL");
  const [modal, setModal] = useState<Modal | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [revealed, setRevealed] = useState<{ id: string; secret: string; expiresAt: number } | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [logFor, setLogFor] = useState<{ id: string; entries: AccessLogEntry[] | null } | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  const digits = (s: string) => (locale === "bn" ? toBengaliDigits(s) : s);
  const rows = filter === "ALL" ? initial : initial.filter((c) => c.category === filter);

  // 30-second auto re-mask: the plaintext is dropped from React state when the timer ends.
  useEffect(() => {
    if (!revealed) return;
    const id = setInterval(() => {
      const n = Date.now();
      setNow(n);
      if (n >= revealed.expiresAt) setRevealed(null);
    }, 250);
    return () => clearInterval(id);
  }, [revealed]);

  async function copy(text: string, key: string) {
    await navigator.clipboard.writeText(text);
    setCopied(key);
    setTimeout(() => setCopied((c) => (c === key ? null : c)), 1500);
  }

  function close() {
    setModal(null);
    setError(null);
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!modal) return;
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    const pinOrPassword = normalizeBengaliDigits(f.pinOrPassword ?? "");
    setBusy(true);
    setError(null);
    try {
      if (modal.kind === "reveal") {
        const { secret } = await call(`/api/credentials/${modal.cred.id}/reveal`, "POST", { pinOrPassword, reason: f.reason });
        setRevealed({ id: modal.cred.id, secret: String(secret), expiresAt: Date.now() + REMASK_SECONDS * 1000 });
        setNow(Date.now());
      } else if (modal.kind === "rotate") {
        await call(`/api/credentials/${modal.cred.id}`, "PATCH", { secret: f.secret, pinOrPassword });
      } else if (modal.kind === "delete") {
        await call(`/api/credentials/${modal.cred.id}`, "DELETE", { pinOrPassword });
      } else {
        await call("/api/credentials", "POST", {
          title: f.title,
          category: f.category,
          serviceUrl: f.serviceUrl,
          usernameOrId: f.usernameOrId,
          secret: f.secret,
          recoveryPhoneOrEmail: f.recoveryPhoneOrEmail,
          notes: f.notes,
          allowedRoles: f.allowManager ? ["SUPER_ADMIN", "MANAGER"] : ["SUPER_ADMIN"],
          pinOrPassword,
        });
      }
      if (modal.kind !== "reveal") router.refresh();
      if (logFor && modal.kind !== "create" && logFor.id === modal.cred.id) void openLog(modal.cred.id);
      close();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function openLog(id: string) {
    setLogFor({ id, entries: null });
    try {
      const { entries } = await call(`/api/credentials/${id}/access-log`, "GET");
      setLogFor({ id, entries: entries as AccessLogEntry[] });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setLogFor(null);
    }
  }

  const pinField = (
    <Field label={t("vault.pinOrPassword")}>
      <input name="pinOrPassword" type="password" required autoFocus autoComplete="off" className={cn(input, "font-mono")} />
    </Field>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-semibold text-blue-900">{t("vault.title")}</h1>
        <span className="rounded-full border border-emerald-600 bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-800">🔒 {t("vault.badge")}</span>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {(["ALL", ...CATEGORIES] as const).map((c) => (
          <button
            key={c}
            type="button"
            aria-pressed={filter === c}
            onClick={() => setFilter(c)}
            className={cn("rounded-full border px-3 py-1 text-sm", filter === c ? "border-blue-900 bg-blue-900 text-white" : "border-stone-300 hover:bg-stone-100")}
          >
            {c === "ALL" ? t("common.all") : t(`vault.categories.${c}`)}
          </button>
        ))}
        {isSuperAdmin && (
          <button type="button" onClick={() => setModal({ kind: "create" })} className={cn(btn, "ml-auto bg-blue-900 text-white hover:bg-blue-800")}>
            + {t("vault.add")}
          </button>
        )}
      </div>

      {error && !modal && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}

      <div className="overflow-x-auto rounded-lg border bg-white">
        <table className="w-full text-left text-sm">
          <thead className="bg-stone-100 text-stone-700">
            <tr>
              <th className="px-3 py-2">{t("vault.service")}</th>
              <th className="px-3 py-2">{t("vault.category")}</th>
              <th className="px-3 py-2">{t("vault.username")}</th>
              <th className="px-3 py-2">{t("vault.secret")}</th>
              <th className="px-3 py-2">{t("vault.allowedRoles")}</th>
              <th className="px-3 py-2">{t("vault.lastRotated")}</th>
              <th className="px-3 py-2">{t("common.actions")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr><td colSpan={7} className="px-3 py-6 text-center text-stone-500">{t("vault.empty")}</td></tr>
            )}
            {rows.map((c) => {
              const shown = revealed?.id === c.id ? revealed : null;
              const remaining = shown ? Math.max(0, Math.ceil((shown.expiresAt - now) / 1000)) : 0;
              return (
                <tr key={c.id} className="border-t align-top">
                  <td className="px-3 py-2">
                    <div className="font-medium">{c.title}</div>
                    {c.serviceUrl && (
                      <a href={c.serviceUrl} target="_blank" rel="noopener noreferrer" className="text-xs text-blue-800 underline">{c.serviceUrl}</a>
                    )}
                  </td>
                  <td className="px-3 py-2"><span className="rounded-full bg-blue-50 px-2 py-0.5 text-xs text-blue-900">{t(`vault.categories.${c.category}`)}</span></td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    <span className="font-mono">{c.usernameOrId}</span>{" "}
                    <button type="button" onClick={() => copy(c.usernameOrId, `u-${c.id}`)} className="text-xs text-blue-800 underline">
                      📋 {copied === `u-${c.id}` ? t("vault.copied") : t("actions.copy")}
                    </button>
                  </td>
                  <td className="min-w-56 px-3 py-2">
                    {shown ? (
                      <div className="space-y-1">
                        <div className="rounded border bg-stone-50 px-2 py-1 font-mono break-all">{shown.secret}</div>
                        <div className="h-1.5 overflow-hidden rounded bg-stone-200" aria-hidden>
                          <div className="h-full bg-amber-500 transition-[width] duration-200" style={{ width: `${(remaining / REMASK_SECONDS) * 100}%` }} />
                        </div>
                        <div className="flex items-center justify-between text-xs text-stone-600">
                          <span>{t("vault.remasking", { seconds: remaining })}</span>
                          <button type="button" onClick={() => copy(shown.secret, `s-${c.id}`)} className="text-blue-800 underline">
                            {copied === `s-${c.id}` ? t("vault.copied") : t("vault.copySecret")}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <span className="font-mono tracking-widest">{c.maskedSecret}</span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-xs">{c.allowedRoles.map((r) => t(`roles.${r}`)).join(", ")}</td>
                  <td className="px-3 py-2 font-mono whitespace-nowrap">{digits(c.lastRotatedAt)}</td>
                  <td className="space-y-1 px-3 py-2">
                    <div className="flex flex-wrap gap-1">
                      <button type="button" onClick={() => setModal({ kind: "reveal", cred: c })} className={cn(btn, "bg-blue-900 text-white hover:bg-blue-800")}>🔐 {t("actions.reveal")}</button>
                      {isSuperAdmin && (
                        <>
                          <button type="button" onClick={() => setModal({ kind: "rotate", cred: c })} className={cn(btn, "border")}>🔄 {t("actions.rotate")}</button>
                          <button type="button" onClick={() => setModal({ kind: "delete", cred: c })} className={cn(btn, "border border-red-600 text-red-700")}>{t("vault.delete")}</button>
                        </>
                      )}
                      <button type="button" onClick={() => (logFor?.id === c.id ? setLogFor(null) : openLog(c.id))} className={cn(btn, "border")}>📜 {t("vault.accessLog")}</button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {logFor && (
        <section className="rounded-lg border bg-white p-4">
          <h2 className="mb-2 font-medium">{t("vault.accessLog")}: {initial.find((c) => c.id === logFor.id)?.title}</h2>
          {logFor.entries === null ? (
            <p className="text-sm text-stone-500">{t("common.loading")}</p>
          ) : logFor.entries.length === 0 ? (
            <p className="text-sm text-stone-500">{t("vault.logEmpty")}</p>
          ) : (
            <ul className="divide-y text-sm">
              {logFor.entries.map((e) => (
                <li key={e.id} className="flex flex-wrap gap-x-4 py-1.5">
                  <span className="font-mono">{digits(new Date(e.at).toLocaleString("en-GB", { timeZone: "Asia/Dhaka" }).replace(/\//g, "-"))}</span>
                  <span className={cn(e.action.includes("FAIL") && "font-medium text-red-700")}>{logLabel(e.action, t)}</span>
                  <span>{e.fullNameEn} ({e.username}, {t(`roles.${e.role}`)})</span>
                  {e.reason && <span className="text-stone-600">“{e.reason}”</span>}
                  {e.ipAddress && <span className="font-mono text-stone-500">{e.ipAddress}</span>}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {modal && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onKeyDown={(e) => e.key === "Escape" && close()}>
          <form onSubmit={submit} className="w-full max-w-lg space-y-3 rounded-lg bg-white p-5 shadow-xl">
            <h2 className="text-lg font-semibold">
              {modal.kind === "reveal" && `🔐 ${t("vault.revealTitle")}: ${modal.cred.title}`}
              {modal.kind === "rotate" && `🔄 ${t("actions.rotate")}: ${modal.cred.title}`}
              {modal.kind === "delete" && `${t("vault.delete")}: ${modal.cred.title}`}
              {modal.kind === "create" && t("vault.add")}
            </h2>

            {modal.kind === "delete" && <p className="text-sm text-red-700">{t("vault.deleteConfirm")}</p>}

            {modal.kind === "create" && (
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label={t("vault.service")}><input name="title" required minLength={2} className={input} /></Field>
                <Field label={t("vault.category")}>
                  <select name="category" className={input}>
                    {CATEGORIES.map((c) => <option key={c} value={c}>{t(`vault.categories.${c}`)}</option>)}
                  </select>
                </Field>
                <Field label={t("vault.serviceUrl")}><input name="serviceUrl" type="url" className={input} /></Field>
                <Field label={t("vault.username")}><input name="usernameOrId" required autoComplete="off" className={input} /></Field>
                <Field label={t("vault.secret")}><input name="secret" type="password" required autoComplete="new-password" className={cn(input, "font-mono")} /></Field>
                <Field label={t("vault.recovery")}><input name="recoveryPhoneOrEmail" className={input} /></Field>
                <div className="sm:col-span-2"><Field label={t("vault.notes")}><textarea name="notes" rows={2} className={input} /></Field></div>
                <label className="flex items-center gap-2 text-sm sm:col-span-2">
                  <input type="checkbox" name="allowManager" value="1" className="size-4" /> {t("vault.allowManager")}
                </label>
              </div>
            )}

            {modal.kind === "rotate" && (
              <Field label={t("vault.newSecret")}><input name="secret" type="password" required autoComplete="new-password" className={cn(input, "font-mono")} /></Field>
            )}

            {pinField}
            {modal.kind === "reveal" && <Field label={t("vault.reason")}><input name="reason" maxLength={500} className={input} /></Field>}

            {error && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}

            <div className="flex justify-end gap-2">
              <button type="button" onClick={close} className={cn(btn, "border")}>{t("actions.cancel")}</button>
              <button type="submit" disabled={busy} className={cn(btn, modal.kind === "delete" ? "bg-red-700 text-white" : "bg-blue-900 text-white hover:bg-blue-800")}>
                {t("actions.confirm")}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

function logLabel(action: string, t: ReturnType<typeof useLanguage>["t"]): string {
  const known = ["CREDENTIAL_REVEALED", "CREDENTIAL_REVEAL_FAILED", "CREDENTIAL_CREATED", "CREDENTIAL_UPDATED", "CREDENTIAL_ROTATED", "CREDENTIAL_DELETED", "CREDENTIAL_INTEGRITY_FAILURE", "STEP_UP_FAILED"] as const;
  return (known as readonly string[]).includes(action) ? t(`vault.log.${action as (typeof known)[number]}`) : action;
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block space-y-1 text-sm">
      <span className="font-medium">{label}</span>
      {children}
    </label>
  );
}
