"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent, type ReactNode } from "react";
import { ImageCapture } from "@/components/image-capture";
import { useLanguage } from "@/components/language-provider";
import { Decimal } from "@/lib/money";
import { cn } from "@/lib/utils";
import { BLOOD_GROUPS, MAX_NOMINEES, memberEnrollmentSchema, nomineeShareTotal, type NomineeInput } from "@/lib/validations/kyc";
import type { TranslationKey } from "@/lib/i18n";

type Area = { id: string; areaCode: string; nameEn: string; nameBn: string; churchName: string };
type Officer = { id: string; username: string; fullNameEn: string; fullNameBn: string | null; assignedAreaId: string | null };
type Result = { id: string; memberNumber: string; shareAccountNumber: string; savingsAccountNumber: string };

const input = "w-full rounded-md border border-stone-300 px-3 py-2 focus:border-blue-900 focus:outline-none focus:ring-2 focus:ring-blue-900/30";
const btn = "min-h-10 rounded-md px-4 text-sm font-medium disabled:opacity-50";
const emptyNominee = (): NomineeInput => ({ fullName: "", relationship: "", address: "", phone: "", nidOrBirthCert: "", sharePercentage: "100" });

export const INITIAL = {
  memberNumber: "", passbookNumber: "", fullNameEn: "", fullNameBn: "", fatherOrHusbandName: "", motherName: "",
  dateOfBirth: "", gender: "MALE", bloodGroup: "", nidOrBirthCertNo: "", birthPlace: "", profession: "",
  mobileNumber: "", secondaryPhone: "", email: "", presentAddress: "", permanentAddress: "", workplaceAddress: "",
  areaId: "", churchName: "", assignedOfficerId: "", admissionDate: "", notes: "",
};
export type Fields = typeof INITIAL;
const STATUSES = ["ACTIVE", "INACTIVE", "SUSPENDED", "BLACKLISTED", "CLOSED", "DECEASED"] as const;
/** Edit mode: pre-filled values; saving PATCHes the member instead of creating one. */
export interface MemberEdit { id: string; fields: Fields; nominees: NomineeInput[]; status: string; hasPhoto: boolean; hasSignature: boolean }
/** Mirrors the non-optional keys of memberEnrollmentSchema so labels show "*" before the clerk hits Save. */
const REQUIRED = new Set<string>(["fullNameEn", "fullNameBn", "fatherOrHusbandName", "motherName", "dateOfBirth", "gender", "nidOrBirthCertNo", "mobileNumber", "presentAddress", "permanentAddress", "churchName"]);

export function EnrollmentForm({ areas, officers, churchNames, edit }: { areas: Area[]; officers: Officer[]; churchNames: string[]; edit?: MemberEdit }) {
  const { t, locale } = useLanguage();
  const router = useRouter();
  const [f, setF] = useState<Fields>(edit?.fields ?? INITIAL);
  const [status, setStatus] = useState(edit?.status ?? "ACTIVE");
  const [sameAddress, setSameAddress] = useState(false);
  const [nominees, setNominees] = useState<NomineeInput[]>(edit?.nominees.length ? edit.nominees : [emptyNominee()]);
  const [photo, setPhoto] = useState<Blob | null>(null);
  const [signature, setSignature] = useState<Blob | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);

  const tr = (msg: string) => (msg.startsWith("validation.") ? t(msg as TranslationKey) : msg);
  const set = (k: keyof Fields) => (e: { target: { value: string } }) => setF((p) => ({ ...p, [k]: e.target.value }));
  const total = nomineeShareTotal(nominees);
  const areaOfficers = officers.filter((o) => !f.areaId || o.assignedAreaId === f.areaId || o.id === f.assignedOfficerId);
  const name = (o: { fullNameEn: string; fullNameBn: string | null }) => (locale === "bn" && o.fullNameBn ? o.fullNameBn : o.fullNameEn);

  function payload() {
    return { ...f, permanentAddress: sameAddress ? f.presentAddress : f.permanentAddress, nominees, ...(edit ? { status } : {}) };
  }

  function chooseArea(areaId: string) {
    const area = areas.find((a) => a.id === areaId);
    setF((p) => ({
      ...p,
      areaId,
      churchName: p.churchName || area?.churchName || "",
      assignedOfficerId: officers.find((o) => o.id === p.assignedOfficerId)?.assignedAreaId === areaId ? p.assignedOfficerId : "",
    }));
  }

  function splitEqually() {
    const n = nominees.length;
    const each = new Decimal(100).div(n).toDecimalPlaces(2, Decimal.ROUND_DOWN);
    const last = new Decimal(100).minus(each.times(n - 1));
    setNominees((list) => list.map((x, i) => ({ ...x, sharePercentage: (i === n - 1 ? last : each).toFixed(2) })));
  }

  const setNominee = (i: number, k: keyof NomineeInput) => (e: { target: { value: string } }) =>
    setNominees((list) => list.map((x, j) => (j === i ? { ...x, [k]: e.target.value } : x)));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    const body = payload();
    const parsed = memberEnrollmentSchema.safeParse(body);
    if (!parsed.success) {
      setErrors(Object.fromEntries(parsed.error.issues.map((i) => [i.path.join(".") || "_", i.message])));
      setFormError(t("enroll.fixErrors"));
      return;
    }
    setErrors({});
    const form = new FormData();
    form.set("data", JSON.stringify(body));
    if (photo) form.set("photo", photo, "photo.jpg");
    if (signature) form.set("signature", signature, "signature.png");
    setBusy(true);
    try {
      const res = await fetch(edit ? `/api/members/${edit.id}` : "/api/members", { method: edit ? "PATCH" : "POST", body: form });
      const data = (await res.json().catch(() => ({}))) as { member?: Result; id?: string; message?: string; issues?: { path: string; message: string }[] };
      if (!res.ok || !(edit ? data.id : data.member)) {
        if (data.issues) setErrors(Object.fromEntries(data.issues.map((i) => [i.path || "_", i.message])));
        setFormError(data.message ? tr(data.message) : t("enroll.fixErrors"));
        return;
      }
      if (edit) {
        router.push(`/members/${edit.id}`);
        router.refresh();
        return;
      }
      setResult(data.member!);
      window.scrollTo({ top: 0 });
    } finally {
      setBusy(false);
    }
  }

  if (result) {
    return (
      <div className="space-y-4 rounded-lg border border-emerald-600 bg-emerald-50 p-6">
        <p role="status" className="text-lg font-medium text-emerald-900">
          ✅ {t("enroll.success", { memberNumber: result.memberNumber, share: result.shareAccountNumber, savings: result.savingsAccountNumber })}
        </p>
        <p className="text-sm text-emerald-900">{t("enroll.openingNote")}</p>
        <div className="flex gap-2">
          <Link href={`/members/${result.id}`} className={cn(btn, "inline-flex items-center bg-blue-900 text-white")}>{t("enroll.viewProfile")}</Link>
          <button type="button" onClick={() => { setResult(null); setF(INITIAL); setNominees([emptyNominee()]); setPhoto(null); setSignature(null); setSameAddress(false); }} className={cn(btn, "border bg-white")}>
            {t("enroll.enrollAnother")}
          </button>
        </div>
      </div>
    );
  }

  const field = (k: keyof Fields, label: string, el: ReactNode, hint?: string) => <Field label={label} required={REQUIRED.has(k)} error={errors[k] && tr(errors[k])} hint={hint}>{el}</Field>;
  const text = (k: keyof Fields, extra: Record<string, unknown> = {}) => (
    <input name={k} value={f[k]} onChange={set(k)} aria-invalid={Boolean(errors[k])} aria-required={REQUIRED.has(k) || undefined} className={cn(input, errors[k] && "border-red-600")} {...extra} />
  );

  return (
    <form onSubmit={submit} noValidate className="space-y-6">
      {formError && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-800">{formError}</p>}

      <Section title={t("enroll.identity")}>
        {field("memberNumber", t("member.memberNumber"), text("memberNumber", { className: cn(input, "font-mono disabled:bg-stone-100"), disabled: !!edit }), edit ? t("memberEdit.numberFixed") : t("enroll.autoNumber"))}
        {field("passbookNumber", t("member.passbookNumber"), text("passbookNumber", { className: cn(input, "font-mono") }))}
        {field("fullNameEn", t("member.fullNameEn"), text("fullNameEn", { required: true }))}
        {field("fullNameBn", t("member.fullNameBn"), text("fullNameBn", { required: true, lang: "bn" }))}
        {field("fatherOrHusbandName", t("member.fatherOrHusbandName"), text("fatherOrHusbandName", { required: true }))}
        {field("motherName", t("member.motherName"), text("motherName", { required: true }))}
        {field("dateOfBirth", t("member.dateOfBirth"), text("dateOfBirth", { placeholder: t("enroll.dateHint"), inputMode: "numeric", className: cn(input, "font-mono") }))}
        {field("gender", t("member.gender"), (
          <select value={f.gender} onChange={set("gender")} className={input}>
            {(["MALE", "FEMALE", "OTHER"] as const).map((g) => <option key={g} value={g}>{t(`gender.${g}`)}</option>)}
          </select>
        ))}
        {field("nidOrBirthCertNo", t("member.nid"), text("nidOrBirthCertNo", { inputMode: "numeric", className: cn(input, "font-mono") }))}
        {field("bloodGroup", t("member.bloodGroup"), (
          <select value={f.bloodGroup} onChange={set("bloodGroup")} className={input}>
            <option value="">—</option>
            {BLOOD_GROUPS.map((g) => <option key={g} value={g}>{g}</option>)}
          </select>
        ))}
        {field("birthPlace", t("enroll.birthPlace"), text("birthPlace"))}
        {field("profession", t("member.profession"), text("profession"))}
      </Section>

      <Section title={t("enroll.contact")}>
        {field("mobileNumber", t("member.mobileNumber"), text("mobileNumber", { inputMode: "tel", placeholder: "01XXXXXXXXX", className: cn(input, "font-mono") }))}
        {field("secondaryPhone", t("enroll.secondaryPhone"), text("secondaryPhone", { inputMode: "tel", className: cn(input, "font-mono") }))}
        {field("email", t("member.email"), text("email", { type: "email" }))}
        {field("admissionDate", t("member.admissionDate"), text("admissionDate", { placeholder: t("enroll.dateHint"), inputMode: "numeric", className: cn(input, "font-mono") }))}
        <div className="sm:col-span-2">{field("presentAddress", t("member.presentAddress"), <textarea rows={2} value={f.presentAddress} onChange={set("presentAddress")} className={cn(input, errors.presentAddress && "border-red-600")} />)}</div>
        <div className="space-y-1 sm:col-span-2">
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={sameAddress} onChange={(e) => setSameAddress(e.target.checked)} className="size-4" /> {t("enroll.sameAsPresent")}</label>
          {!sameAddress && field("permanentAddress", t("member.permanentAddress"), <textarea rows={2} value={f.permanentAddress} onChange={set("permanentAddress")} className={cn(input, errors.permanentAddress && "border-red-600")} />)}
        </div>
        <div className="sm:col-span-2">{field("workplaceAddress", t("enroll.workplaceAddress"), text("workplaceAddress"))}</div>
      </Section>

      <Section title={t("enroll.parish")}>
        {field("areaId", t("member.area"), (
          <select value={f.areaId} onChange={(e) => chooseArea(e.target.value)} className={input}>
            <option value="">—</option>
            {areas.map((a) => <option key={a.id} value={a.id}>{a.areaCode} — {locale === "bn" ? a.nameBn : a.nameEn}</option>)}
          </select>
        ))}
        {field("churchName", t("member.churchName"), (
          <>
            <input list="church-names" value={f.churchName} onChange={set("churchName")} className={cn(input, errors.churchName && "border-red-600")} />
            <datalist id="church-names">{churchNames.map((c) => <option key={c} value={c} />)}</datalist>
          </>
        ))}
        {edit && (
          <Field label={t("member.status")} hint={t("memberEdit.statusHint")}>
            <select value={status} onChange={(e) => setStatus(e.target.value)} className={input}>
              {STATUSES.map((s) => <option key={s} value={s}>{t(`status.${s}` as TranslationKey)}</option>)}
            </select>
          </Field>
        )}
        {field("assignedOfficerId", t("member.assignedOfficer"), (
          <select value={f.assignedOfficerId} onChange={set("assignedOfficerId")} className={input}>
            <option value="">{t("enroll.noOfficer")}</option>
            {areaOfficers.map((o) => <option key={o.id} value={o.id}>{name(o)} ({o.username})</option>)}
          </select>
        ))}
      </Section>

      <Section title={t("enroll.media")}>
        <ImageCapture mode="photo" label={t("member.photo")} hint={edit?.hasPhoto ? t("memberEdit.keepFile") : t("enroll.photoHint")} value={photo} onChange={setPhoto} />
        <ImageCapture mode="signature" label={t("member.signature")} hint={edit?.hasSignature ? t("memberEdit.keepFile") : t("enroll.signatureHint")} value={signature} onChange={setSignature} />
      </Section>

      <section className="space-y-3 rounded-lg border bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">{t("nominee.title")}</h2>
          <div className="flex gap-2">
            {nominees.length > 1 && <button type="button" onClick={splitEqually} className={cn(btn, "border")}>{t("enroll.splitEqually")}</button>}
            {nominees.length < MAX_NOMINEES && (
              <button type="button" onClick={() => setNominees((l) => [...l, { ...emptyNominee(), sharePercentage: "" }])} className={cn(btn, "border")}>+ {t("actions.addNominee")}</button>
            )}
          </div>
        </div>
        {nominees.map((n, i) => {
          const err = (k: string) => errors[`nominees.${i}.${k}`] && tr(errors[`nominees.${i}.${k}`]!);
          const nInput = (k: keyof NomineeInput, extra: Record<string, unknown> = {}) => (
            <input value={String(n[k] ?? "")} onChange={setNominee(i, k)} className={cn(input, err(k) && "border-red-600")} {...extra} />
          );
          return (
            <div key={i} className="grid gap-3 rounded-md border border-stone-200 p-3 sm:grid-cols-6">
              <div className="sm:col-span-2"><Field required label={`${i + 1}. ${t("nominee.fullName")}`} error={err("fullName")}>{nInput("fullName")}</Field></div>
              <Field required label={t("nominee.relationship")} error={err("relationship")}>{nInput("relationship")}</Field>
              <Field label={t("nominee.phone")} error={err("phone")}>{nInput("phone", { inputMode: "tel", className: cn(input, "font-mono") })}</Field>
              <Field label={t("nominee.nid")} error={err("nidOrBirthCert")}>{nInput("nidOrBirthCert", { inputMode: "numeric", className: cn(input, "font-mono") })}</Field>
              <Field required label={t("nominee.sharePercentage")} error={err("sharePercentage")}>
                {nInput("sharePercentage", { inputMode: "decimal", className: cn(input, "text-right font-mono tabular-nums") })}
              </Field>
              <div className="sm:col-span-5"><Field required label={t("nominee.address")} error={err("address")}>{nInput("address")}</Field></div>
              <div className="flex items-end">
                {nominees.length > 1 && (
                  <button type="button" onClick={() => setNominees((l) => l.filter((_, j) => j !== i))} className={cn(btn, "border text-red-700")}>{t("actions.remove")}</button>
                )}
              </div>
            </div>
          );
        })}
        <div>
          <div className="flex h-3 overflow-hidden rounded bg-stone-200" aria-hidden>
            {nominees.map((n, i) => {
              let pct = 0;
              try {
                pct = Math.min(100, Math.max(0, new Decimal(String(n.sharePercentage) || 0).toNumber())); // display width only
              } catch {
                pct = 0;
              }
              return <div key={i} style={{ width: `${pct}%` }} className={["bg-blue-900", "bg-emerald-600", "bg-amber-500"][i]} />;
            })}
          </div>
          <p className={cn("mt-1 text-sm font-medium", total.eq(100) ? "text-emerald-700" : "text-red-700")}>
            {t("nominee.totalShare")}: <span className="font-mono tabular-nums">{total.toFixed(2)}%</span>
            {!total.eq(100) && ` — ${t("validation.nomineeShareTotal", { total: total.toFixed(2) })}`}
          </p>
          {(errors.nominees || errors._) && <p className="text-sm text-red-700">{tr(errors.nominees ?? errors._!)}</p>}
        </div>
      </section>

      <Section title={t("enroll.notes")}>
        <div className="sm:col-span-2"><textarea rows={2} value={f.notes} onChange={set("notes")} aria-label={t("enroll.notes")} className={input} /></div>
      </Section>

      <div className="flex justify-end gap-2">
        {edit && <Link href={`/members/${edit.id}`} className={cn(btn, "inline-flex items-center border")}>{t("actions.cancel")}</Link>}
        <button type="submit" disabled={busy} className={cn(btn, "bg-blue-900 text-white hover:bg-blue-800")}>{busy ? t("common.loading") : t("actions.save")}</button>
      </div>
    </form>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-lg border bg-white p-4">
      <h2 className="mb-3 font-semibold">{title}</h2>
      <div className="grid gap-4 sm:grid-cols-2">{children}</div>
    </section>
  );
}

function Field({ label, error, hint, required, children }: { label: string; error?: string | false; hint?: string; required?: boolean; children: ReactNode }) {
  return (
    <label className="block space-y-1 text-sm">
      <span className="font-medium">{label}{required && <span aria-hidden className="text-red-700"> *</span>}</span>
      {children}
      {hint && !error && <span className="block text-xs text-stone-500">{hint}</span>}
      {error && <span className="block text-xs text-red-700">{error}</span>}
    </label>
  );
}
