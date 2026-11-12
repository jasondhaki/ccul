"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import type { Role, StaffStatus } from "@prisma/client";
import { useLanguage } from "@/components/language-provider";
import { normalizeBengaliDigits } from "@/lib/formatters";
import { cn } from "@/lib/utils";

export interface StaffRow {
  id: string;
  username: string;
  fullNameEn: string;
  fullNameBn: string | null;
  role: Role;
  status: StaffStatus;
  lastLoginAt: string | null;
  area: { areaCode: string; nameEn: string; nameBn: string } | null;
  memberCount: number;
}

interface Area {
  id: string;
  areaCode: string;
  nameEn: string;
  nameBn: string;
}

const ROLES: Role[] = ["SUPER_ADMIN", "MANAGER", "ACCOUNTANT", "TELLER", "FIELD_OFFICER", "AUDITOR"];
const input = "w-full rounded-md border border-stone-300 px-3 py-2 focus:border-blue-900 focus:outline-none focus:ring-2 focus:ring-blue-900/30";
const btn = "min-h-10 rounded-md px-3 text-sm font-medium disabled:opacity-50";

type ApiError = { message?: string; issues?: { path: string; message: string }[] };

async function send(url: string, method: string, body: unknown): Promise<{ ok: true; data: unknown } | { ok: false; error: string }> {
  const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = (await res.json().catch(() => ({}))) as ApiError;
  if (res.ok) return { ok: true, data };
  return { ok: false, error: data.issues?.map((i) => `${i.path}: ${i.message}`).join(" · ") || data.message || `HTTP ${res.status}` };
}

export function StaffManager({ rows, areas, currentUserId }: { rows: StaffRow[]; areas: Area[]; currentUserId: string }) {
  const { t, locale, formatDate } = useLanguage();
  const router = useRouter();
  const [showCreate, setShowCreate] = useState(false);
  const [role, setRole] = useState<Role>("TELLER");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [pending, setPending] = useState<{ row: StaffRow; status: StaffStatus } | null>(null);

  const officers = rows.filter((r) => r.role === "FIELD_OFFICER" && r.status === "ACTIVE");
  const name = (r: { fullNameEn: string; fullNameBn: string | null }) => (locale === "bn" && r.fullNameBn ? r.fullNameBn : r.fullNameEn);
  const areaName = (a: { nameEn: string; nameBn: string }) => (locale === "bn" ? a.nameBn : a.nameEn);

  async function onCreate(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const body = Object.fromEntries(new FormData(form)) as Record<string, string>;
    body.pin = normalizeBengaliDigits(body.pin ?? "");
    body.phone = normalizeBengaliDigits(body.phone ?? "");
    setBusy(true);
    const res = await send("/api/staff", "POST", body);
    setBusy(false);
    if (!res.ok) return setNotice({ kind: "error", text: res.error });
    form.reset();
    setShowCreate(false);
    setNotice({ kind: "ok", text: t("staff.created") });
    router.refresh();
  }

  async function onChangeStatus(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!pending) return;
    const body = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    setBusy(true);
    const res = await send(`/api/staff/${pending.row.id}/status`, "PATCH", {
      status: pending.status,
      replacementOfficerId: body.replacementOfficerId || undefined,
      reason: body.reason || undefined,
    });
    setBusy(false);
    if (!res.ok) return setNotice({ kind: "error", text: res.error });
    const d = res.data as { reassignedMembers: number; flaggedBatches: number };
    setPending(null);
    setNotice({ kind: "ok", text: t("staff.statusChanged", { members: d.reassignedMembers, batches: d.flaggedBatches }) });
    router.refresh();
  }

  const needsReplacement = pending && pending.status !== "ACTIVE" && pending.row.role === "FIELD_OFFICER" && pending.row.memberCount > 0;

  return (
    <div className="space-y-4">
      {notice && (
        <p role={notice.kind === "error" ? "alert" : "status"} className={cn("rounded-md px-3 py-2 text-sm", notice.kind === "error" ? "bg-red-50 text-red-800" : "bg-emerald-50 text-emerald-800")}>
          {notice.text}
        </p>
      )}

      <button type="button" onClick={() => setShowCreate((v) => !v)} className={cn(btn, "bg-blue-900 text-white hover:bg-blue-800")}>
        {t("staff.add")}
      </button>

      {showCreate && (
        <form onSubmit={onCreate} className="grid gap-4 rounded-lg border bg-white p-4 sm:grid-cols-2">
          <Field label={t("staff.username")}><input name="username" required autoComplete="off" className={input} /></Field>
          <Field label={t("staff.email")}><input name="email" type="email" className={input} /></Field>
          <Field label={t("staff.fullNameEn")}><input name="fullNameEn" required className={input} /></Field>
          <Field label={t("staff.fullNameBn")}><input name="fullNameBn" className={input} /></Field>
          <Field label={t("staff.phone")}><input name="phone" inputMode="numeric" placeholder="01XXXXXXXXX" className={input} /></Field>
          <Field label={t("staff.role")}>
            <select name="role" value={role} onChange={(e) => setRole(e.target.value as Role)} className={input}>
              {ROLES.map((r) => <option key={r} value={r}>{t(`roles.${r}`)}</option>)}
            </select>
          </Field>
          <Field label={t("staff.area")}>
            <select name="assignedAreaId" required={role === "FIELD_OFFICER"} className={input} defaultValue="">
              <option value="">{t("staff.noArea")}</option>
              {areas.map((a) => <option key={a.id} value={a.id}>{a.areaCode} — {areaName(a)}</option>)}
            </select>
          </Field>
          <Field label={t("staff.password")}><input name="password" type="password" minLength={10} required autoComplete="new-password" className={input} /></Field>
          <Field label={t("staff.pin")} hint={t("staff.pinHint")}>
            <input name="pin" type="password" inputMode="numeric" maxLength={6} required={role === "SUPER_ADMIN" || role === "MANAGER"} autoComplete="off" className={cn(input, "font-mono")} />
          </Field>
          <div className="flex items-end gap-2 sm:col-span-2">
            <button type="submit" disabled={busy} className={cn(btn, "bg-blue-900 text-white hover:bg-blue-800")}>{t("actions.save")}</button>
            <button type="button" onClick={() => setShowCreate(false)} className={cn(btn, "border")}>{t("actions.cancel")}</button>
          </div>
        </form>
      )}

      <div className="overflow-x-auto rounded-lg border bg-white">
        <table className="w-full text-left text-sm">
          <thead className="bg-stone-100 text-stone-700">
            <tr>
              <th className="px-3 py-2">{t("staff.fullNameEn")}</th>
              <th className="px-3 py-2">{t("staff.username")}</th>
              <th className="px-3 py-2">{t("staff.role")}</th>
              <th className="px-3 py-2">{t("staff.area")}</th>
              <th className="px-3 py-2 text-right">{t("staff.members")}</th>
              <th className="px-3 py-2">{t("member.status")}</th>
              <th className="px-3 py-2">{t("staff.lastLogin")}</th>
              <th className="px-3 py-2">{t("common.actions")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-t">
                <td className="px-3 py-2">{name(r)}</td>
                <td className="px-3 py-2 font-mono">{r.username}</td>
                <td className="px-3 py-2">{t(`roles.${r.role}`)}</td>
                <td className="px-3 py-2">{r.area ? r.area.areaCode : "—"}</td>
                <td className="px-3 py-2 text-right font-mono tabular-nums">{r.memberCount}</td>
                <td className="px-3 py-2">
                  <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", r.status === "ACTIVE" ? "bg-emerald-100 text-emerald-800" : r.status === "SUSPENDED" ? "bg-amber-100 text-amber-800" : "bg-stone-200 text-stone-700")}>
                    {t(`status.${r.status}`)}
                  </span>
                </td>
                <td className="px-3 py-2">{r.lastLoginAt ? formatDate(r.lastLoginAt) : t("staff.never")}</td>
                <td className="space-x-1 px-3 py-2 whitespace-nowrap">
                  {r.id !== currentUserId && r.status !== "TERMINATED" && (
                    <>
                      {r.status === "ACTIVE" ? (
                        <button type="button" onClick={() => setPending({ row: r, status: "SUSPENDED" })} className={cn(btn, "border border-amber-600 text-amber-800")}>{t("staff.suspend")}</button>
                      ) : (
                        <button type="button" onClick={() => setPending({ row: r, status: "ACTIVE" })} className={cn(btn, "border border-emerald-600 text-emerald-800")}>{t("staff.reactivate")}</button>
                      )}
                      <button type="button" onClick={() => setPending({ row: r, status: "TERMINATED" })} className={cn(btn, "border border-red-600 text-red-700")}>{t("staff.terminate")}</button>
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {pending && (
        <form onSubmit={onChangeStatus} aria-label={t("staff.changeStatus")} className="space-y-3 rounded-lg border-2 border-blue-900 bg-white p-4">
          <p className="font-medium">
            {t("staff.changeStatus")}: {name(pending.row)} → {t(`status.${pending.status}`)}
          </p>
          {pending.status === "TERMINATED" && <p className="text-sm text-red-700">{t("staff.terminateWarning")}</p>}
          {needsReplacement && (
            <Field label={t("staff.replacement")} hint={t("staff.replacementHint", { count: pending.row.memberCount })}>
              <select name="replacementOfficerId" required className={input} defaultValue="">
                <option value="" disabled>—</option>
                {officers.filter((o) => o.id !== pending.row.id).map((o) => <option key={o.id} value={o.id}>{name(o)} ({o.username})</option>)}
              </select>
            </Field>
          )}
          <Field label={t("staff.reason")}><input name="reason" maxLength={500} className={input} /></Field>
          <div className="flex gap-2">
            <button type="submit" disabled={busy} className={cn(btn, "bg-blue-900 text-white hover:bg-blue-800")}>{t("actions.confirm")}</button>
            <button type="button" onClick={() => setPending(null)} className={cn(btn, "border")}>{t("actions.cancel")}</button>
          </div>
        </form>
      )}
    </div>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1 text-sm">
      <span className="font-medium">{label}</span>
      {children}
      {hint && <span className="block text-xs text-stone-500">{hint}</span>}
    </label>
  );
}
