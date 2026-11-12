"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent, type ReactNode } from "react";
import { useLanguage } from "@/components/language-provider";
import { cn } from "@/lib/utils";
import type { listAreas } from "@/modules/areas/service";

type Area = Awaited<ReturnType<typeof listAreas>>[number];
type Officer = { id: string; username: string; fullNameEn: string; fullNameBn: string | null };

const DAYS = ["SATURDAY", "SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY"] as const;
const input = "w-full rounded-md border border-stone-300 px-3 py-2 focus:border-blue-900 focus:outline-none focus:ring-2 focus:ring-blue-900/30";
const btn = "min-h-9 rounded-md px-3 text-sm font-medium disabled:opacity-50";

async function send(url: string, method: string, body: unknown) {
  const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = (await res.json().catch(() => ({}))) as { message?: string; issues?: { path: string; message: string }[] };
  if (!res.ok) throw new Error(data.issues?.map((i) => `${i.path}: ${i.message}`).join(" · ") || data.message || `HTTP ${res.status}`);
  return data;
}

export function AreaManager({ areas, unassigned, canEdit }: { areas: Area[]; unassigned: Officer[]; canEdit: boolean }) {
  const { t, locale } = useLanguage();
  const router = useRouter();
  const [editing, setEditing] = useState<Area | "new" | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const name = (o: { fullNameEn: string; fullNameBn: string | null }) => (locale === "bn" && o.fullNameBn ? o.fullNameBn : o.fullNameEn);

  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    try {
      await fn();
      setNotice({ ok: true, text: t("areas.saved") });
      setEditing(null);
      router.refresh();
    } catch (e) {
      setNotice({ ok: false, text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  }

  function onSave(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(e.currentTarget));
    void run(() => (editing === "new" ? send("/api/areas", "POST", body) : send(`/api/areas/${(editing as Area).id}`, "PATCH", body)));
  }

  const assign = (officerId: string, areaId: string | null) => run(() => send("/api/areas/assign-officer", "POST", { officerId, areaId }));

  return (
    <div className="space-y-4">
      {!canEdit && <p className="rounded-md bg-stone-100 px-3 py-2 text-sm text-stone-700">{t("areas.forbidden")}</p>}
      {notice && (
        <p role={notice.ok ? "status" : "alert"} className={cn("rounded-md px-3 py-2 text-sm", notice.ok ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-800")}>
          {notice.text}
        </p>
      )}
      {canEdit && (
        <button type="button" onClick={() => setEditing("new")} className={cn(btn, "bg-blue-900 text-white hover:bg-blue-800")}>+ {t("areas.add")}</button>
      )}

      {editing && (
        <form key={editing === "new" ? "new" : editing.id} onSubmit={onSave} className="grid gap-3 rounded-lg border-2 border-blue-900 bg-white p-4 sm:grid-cols-2">
          <Field label={t("areas.code")}><input name="areaCode" required defaultValue={editing === "new" ? "" : editing.areaCode} className={cn(input, "font-mono uppercase")} /></Field>
          <Field label={t("areas.church")}><input name="churchName" required defaultValue={editing === "new" ? "" : editing.churchName} className={input} /></Field>
          <Field label={t("areas.nameEn")}><input name="nameEn" required defaultValue={editing === "new" ? "" : editing.nameEn} className={input} /></Field>
          <Field label={t("areas.nameBn")}><input name="nameBn" required defaultValue={editing === "new" ? "" : editing.nameBn} className={input} /></Field>
          <Field label={t("areas.meetingDay")}>
            <select name="meetingDay" defaultValue={editing === "new" ? "" : (editing.meetingDay ?? "")} className={input}>
              <option value="">{t("areas.noDay")}</option>
              {DAYS.map((d) => <option key={d} value={d}>{t(`areas.days.${d}`)}</option>)}
            </select>
          </Field>
          <div className="flex items-end gap-2">
            <button type="submit" disabled={busy} className={cn(btn, "bg-blue-900 text-white hover:bg-blue-800")}>{t("actions.save")}</button>
            <button type="button" onClick={() => setEditing(null)} className={cn(btn, "border")}>{t("actions.cancel")}</button>
          </div>
        </form>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        {areas.map((a) => (
          <section key={a.id} className={cn("space-y-3 rounded-lg border bg-white p-4", !a.isActive && "opacity-60")}>
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="font-mono text-sm text-blue-900">{a.areaCode}{!a.isActive && ` · ${t("areas.inactive")}`}</p>
                <h2 className="font-semibold">{locale === "bn" ? a.nameBn : a.nameEn}</h2>
                <p className="text-sm text-stone-600">{a.churchName}{a.meetingDay && ` · ${t(`areas.days.${a.meetingDay as (typeof DAYS)[number]}`)}`}</p>
              </div>
              <div className="text-right">
                <p className="font-mono text-lg tabular-nums">{a._count.members}</p>
                <p className="text-xs text-stone-500">{t("areas.activeMembers")}</p>
              </div>
            </div>
            <div>
              <p className="text-xs font-medium text-stone-500">{t("areas.officers")}</p>
              <ul className="mt-1 space-y-1">
                {a.officers.map((o) => (
                  <li key={o.id} className="flex items-center justify-between text-sm">
                    <span>{name(o)} <span className="font-mono text-stone-500">({o.username})</span></span>
                    {canEdit && <button type="button" disabled={busy} onClick={() => assign(o.id, null)} className="text-xs text-red-700 underline">{t("areas.remove")}</button>}
                  </li>
                ))}
              </ul>
            </div>
            {canEdit && (
              <div className="flex flex-wrap items-center gap-2 border-t pt-3">
                {a.isActive && unassigned.length > 0 && (
                  <select aria-label={t("areas.assignOfficer")} defaultValue="" disabled={busy} onChange={(e) => e.target.value && assign(e.target.value, a.id)} className={cn(input, "w-auto py-1 text-sm")}>
                    <option value="">+ {t("areas.assignOfficer")}</option>
                    {unassigned.map((o) => <option key={o.id} value={o.id}>{name(o)} ({o.username})</option>)}
                  </select>
                )}
                <button type="button" onClick={() => setEditing(a)} className={cn(btn, "border")}>{t("actions.edit")}</button>
                <button type="button" disabled={busy} onClick={() => run(() => send(`/api/areas/${a.id}`, "PATCH", { isActive: !a.isActive }))} className={cn(btn, "border")}>
                  {a.isActive ? t("areas.deactivate") : t("areas.activate")}
                </button>
              </div>
            )}
          </section>
        ))}
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block space-y-1 text-sm">
      <span className="font-medium">{label}</span>
      {children}
    </label>
  );
}
