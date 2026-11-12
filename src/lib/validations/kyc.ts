import { z } from "zod";
import { normalizeBengaliDigits, parseDateBd } from "@/lib/formatters";
import { Decimal } from "@/lib/money";

/**
 * KYC rules shared by client forms and API handlers. Error messages are translation keys
 * (`validation.*`) so the UI can show them in EN or বাংলা.
 */
export const BD_MOBILE_REGEX = /^01[3-9]\d{8}$/;
export const NID_REGEX = /^(?:\d{10}|\d{13}|\d{17})$/;
export const BLOOD_GROUPS = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"] as const;
export const MAX_NOMINEES = 3;

const digits = (v: unknown) => (typeof v === "string" ? normalizeBengaliDigits(v).replace(/[\s-]/g, "") : v);
const blankToUndefined = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);

export const mobileSchema = z.preprocess(digits, z.string({ error: "validation.required" }).regex(BD_MOBILE_REGEX, "validation.invalidMobile"));
export const optionalMobileSchema = z.preprocess((v) => blankToUndefined(digits(v)), mobileSchema.optional());
export const nidSchema = z.preprocess(digits, z.string({ error: "validation.required" }).regex(NID_REGEX, "validation.invalidNid"));
export const optionalNidSchema = z.preprocess((v) => blankToUndefined(digits(v)), nidSchema.optional());

const text = (max: number) => z.string({ error: "validation.required" }).trim().min(1, "validation.required").max(max);
const optionalText = (max: number) => z.preprocess(blankToUndefined, z.string().trim().max(max).optional());

/** DD-MM-YYYY (Bengali digits allowed) → UTC date. */
export const bdDateSchema = z.preprocess((v) => {
  if (v instanceof Date) return v;
  if (typeof v !== "string") return v;
  try {
    return parseDateBd(v);
  } catch {
    return "invalid";
  }
}, z.date({ error: "validation.invalidDate" }));

/** Percent with at most 2 decimals, 0 < p ≤ 100, kept as a string so no float ever touches it. */
const percentSchema = z.preprocess(
  (v) => (typeof v === "number" ? String(v) : typeof v === "string" ? normalizeBengaliDigits(v).trim() : v),
  z
    .string({ error: "validation.invalidPercent" })
    .regex(/^\d{1,3}(\.\d{1,2})?$/, "validation.invalidPercent")
    .refine((p) => new Decimal(p).gt(0) && new Decimal(p).lte(100), "validation.invalidPercent"),
);

export const nomineeSchema = z.object({
  fullName: text(150),
  relationship: text(60),
  address: text(300),
  phone: optionalMobileSchema,
  nidOrBirthCert: optionalNidSchema,
  sharePercentage: percentSchema,
});
/** Form-side shape (all strings) — preprocessors make z.input too loose to be useful here. */
export interface NomineeInput {
  fullName: string;
  relationship: string;
  address: string;
  phone?: string;
  nidOrBirthCert?: string;
  sharePercentage: string;
}

/** Exact Decimal sum, so 33.33 + 33.33 + 33.34 passes and 33.33 × 3 does not. */
export function nomineeShareTotal(nominees: readonly { sharePercentage: unknown }[]): Decimal {
  return nominees.reduce((acc, n) => {
    try {
      return acc.plus(new Decimal(normalizeBengaliDigits(String(n.sharePercentage)) || 0));
    } catch {
      return acc;
    }
  }, new Decimal(0));
}

export const nomineesSchema = z
  .array(nomineeSchema)
  .min(1, "validation.nomineeCount")
  .max(MAX_NOMINEES, "validation.nomineeCount")
  .refine((list) => nomineeShareTotal(list).eq(100), "validation.nomineeShareExact");

export const memberEnrollmentSchema = z.object({
  memberNumber: z.preprocess(
    (v) => blankToUndefined(typeof v === "string" ? normalizeBengaliDigits(v).trim().toUpperCase() : v),
    z.string().regex(/^[A-Z0-9-]{1,20}$/, "validation.invalidMemberNumber").optional(),
  ),
  passbookNumber: z.preprocess(blankToUndefined, z.string().trim().max(30).optional()),
  fullNameEn: text(150),
  fullNameBn: text(150),
  fatherOrHusbandName: text(150),
  motherName: text(150),
  dateOfBirth: bdDateSchema.refine((d) => d.getTime() < Date.now(), "validation.invalidDate"),
  gender: z.enum(["MALE", "FEMALE", "OTHER"], { error: "validation.required" }),
  nationality: z.preprocess(blankToUndefined, z.string().trim().max(60).default("Bangladeshi")),
  birthPlace: optionalText(100),
  religion: z.preprocess(blankToUndefined, z.string().trim().max(60).default("Christianity")),
  churchName: text(150),
  areaId: z.preprocess(blankToUndefined, z.string().optional()),
  assignedOfficerId: z.preprocess(blankToUndefined, z.string().optional()),
  profession: optionalText(100),
  workplaceAddress: optionalText(300),
  presentAddress: text(300),
  permanentAddress: text(300),
  mobileNumber: mobileSchema,
  secondaryPhone: optionalMobileSchema,
  email: z.preprocess(blankToUndefined, z.string().trim().toLowerCase().email("validation.invalidEmail").optional()),
  nidOrBirthCertNo: nidSchema,
  bloodGroup: z.preprocess(blankToUndefined, z.enum(BLOOD_GROUPS).optional()),
  admissionDate: z.preprocess(blankToUndefined, bdDateSchema.optional()),
  notes: optionalText(1000),
  nominees: z.array(z.unknown(), { error: "validation.nomineeCount" }).pipe(nomineesSchema),
});
export type MemberEnrollmentInput = z.input<typeof memberEnrollmentSchema>;
export type MemberEnrollment = z.output<typeof memberEnrollmentSchema>;
