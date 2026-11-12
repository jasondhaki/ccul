/**
 * Bangladeshi Bulk SMS adapter (docs/architecture_and_infrastructure_specification.md §4.1).
 * Bengali text goes out as Unicode; MSISDNs are normalised to 8801XXXXXXXXX. Every attempt is
 * written to NotificationLog with the raw provider response.
 */
import { env } from "@/env";
import { prisma } from "@/lib/db";

export type NotificationTrigger =
  | "RECEIPT_CONFIRMATION"
  | "LOAN_DISBURSED"
  | "INSTALLMENT_REMINDER"
  | "DEFAULTER_3_MONTHS"
  | "GUARANTOR_4_MONTHS";

export interface SendSmsParams {
  memberId: string;
  recipientPhone: string;
  messageEn: string;
  messageBn: string;
  preferredLanguage?: "en" | "bn";
  triggerReason: NotificationTrigger;
}

export type DeliveryStatus = "SENT" | "FAILED";

/** 01XXXXXXXXX / 8801XXXXXXXXX / +8801XXXXXXXXX → 8801XXXXXXXXX; null when not a valid BD mobile. */
export function normalizeMsisdn(phone: string): string | null {
  const digits = phone.replace(/[\s\-+]/g, "");
  const local = digits.startsWith("880") ? digits.slice(2) : digits;
  return /^01[3-9]\d{8}$/.test(local) ? `88${local}` : null;
}

export const SmsTemplates = {
  defaulterNotice: (p: { nameBn: string; nameEn: string; memberNo: string; accountNo: string; missedMonths: number; totalDueBdt: string; phone: string }) => ({
    bn: `প্রিয় সদস্য ${p.nameBn} (সদস্য নং: ${p.memberNo}), খ্রীষ্টিয়ান মিতব্যয়ী কো-অপারেটিভ ক্রেডিট ইউনিয়ন লিঃ-এ আপনার হিসাব নং ${p.accountNo}-এর পরপর ${p.missedMonths} মাসের কিস্তি (মোট ৳${p.totalDueBdt}) বকেয়া রয়েছে। জরিমানা এড়াতে দ্রুত পরিশোধ করুন। যোগাযোগ: ${p.phone}`,
    en: `Dear Member ${p.nameEn} (ID: ${p.memberNo}), your CMCCUL Account ${p.accountNo} has ${p.missedMonths} consecutive overdue installments (Total Due: BDT ${p.totalDueBdt}). Please settle promptly. Contact: ${p.phone}`,
  }),
  guarantorNotice: (p: { guarantorName: string; borrowerNameBn: string; borrowerNameEn: string; borrowerNo: string; accountNo: string; missedMonths: number; totalDueBdt: string; phone: string }) => ({
    bn: `প্রিয় ${p.guarantorName}, আপনি জামিনদার হিসেবে থাকা ঋণ হিসাব নং ${p.accountNo} (ঋণগ্রহীতা: ${p.borrowerNameBn}, সদস্য নং ${p.borrowerNo})-এর পরপর ${p.missedMonths} মাসের কিস্তি (মোট ৳${p.totalDueBdt}) বকেয়া। আপনার জামানতকৃত শেয়ার/সঞ্চয় ঝুঁকিতে রয়েছে। যোগাযোগ: ${p.phone}`,
    en: `Dear ${p.guarantorName}, loan ${p.accountNo} you guaranteed (borrower ${p.borrowerNameEn}, ID ${p.borrowerNo}) has ${p.missedMonths} consecutive overdue installments (BDT ${p.totalDueBdt}). Your pledged share/savings lien is at risk. Contact: ${p.phone}`,
  }),
};

/**
 * Provider request shapes. ponytail: field names follow each gateway's published HTTP API as of 2026;
 * confirm against the contracted provider's credentials sheet before go-live (SMS_API_URL is per provider).
 */
function buildRequest(msisdn: string, text: string, csmsId: string): { url: string; init: RequestInit } {
  const url = env.SMS_API_URL!;
  const key = env.SMS_API_KEY ?? "";
  const form = (o: Record<string, string>) => ({ method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(o).toString() });
  switch (env.SMS_PROVIDER) {
    case "SSL_WIRELESS":
      return { url, init: { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify({ api_token: key, sid: env.SMS_SENDER_ID, msisdn, sms: text, csms_id: csmsId }) } };
    case "GREENWEB":
      return { url, init: form({ token: key, to: msisdn, message: text }) };
    case "BULKSMSBD":
      return { url, init: form({ api_key: key, senderid: env.SMS_SENDER_ID, number: msisdn, message: text, type: "unicode" }) };
    default: // MIMSMS
      return { url, init: form({ api_key: key, senderid: env.SMS_SENDER_ID, contacts: msisdn, msg: text, type: "unicode" }) };
  }
}

/** Sends one SMS (unless disabled in Settings) and logs it. Never throws: failures are recorded as FAILED. */
export async function dispatchMemberSms(params: SendSmsParams): Promise<DeliveryStatus | "DISABLED"> {
  const settings = await prisma.systemSetting.findUnique({ where: { id: "default" }, select: { smsNotificationsEnabled: true } });
  if (!settings?.smsNotificationsEnabled) return "DISABLED";

  const messageBody = (params.preferredLanguage ?? "bn") === "bn" ? params.messageBn : params.messageEn;
  const msisdn = normalizeMsisdn(params.recipientPhone);
  let deliveryStatus: DeliveryStatus;
  let providerResponse: string;

  if (!msisdn) {
    deliveryStatus = "FAILED";
    providerResponse = "INVALID_MSISDN";
  } else if (env.SMS_PROVIDER === "CONSOLE_MOCK" || !env.SMS_API_URL) {
    console.info(`[SMS_MOCK -> ${msisdn}] (${params.triggerReason}): ${messageBody}`);
    deliveryStatus = "SENT";
    providerResponse = "MOCK_DELIVERED_OK";
  } else {
    try {
      const { url, init } = buildRequest(msisdn, messageBody, `${Date.now()}${Math.floor(Math.random() * 1e6)}`);
      const res = await fetch(url, { ...init, signal: AbortSignal.timeout(15_000) });
      providerResponse = (await res.text()).slice(0, 2000);
      deliveryStatus = res.ok ? "SENT" : "FAILED";
    } catch (err) {
      deliveryStatus = "FAILED";
      providerResponse = err instanceof Error ? err.message : "UNKNOWN_SMS_ERROR";
    }
  }

  await prisma.notificationLog.create({
    data: { memberId: params.memberId, channel: "SMS", recipientAddress: params.recipientPhone, messageBody, triggerReason: params.triggerReason, deliveryStatus, providerResponse },
  });
  return deliveryStatus;
}
