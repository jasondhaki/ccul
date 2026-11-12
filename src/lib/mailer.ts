/** Nodemailer dispatcher for defaulter notices and statements. Logs every attempt to NotificationLog. */
import nodemailer, { type Transporter } from "nodemailer";
import { env } from "@/env";
import { prisma } from "@/lib/db";
import type { DeliveryStatus, NotificationTrigger } from "@/lib/sms-gateway";

let transport: Transporter | null = null;
function getTransport(): Transporter {
  transport ??= nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_PORT === 465,
    auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined,
  });
  return transport;
}

export interface SendEmailParams {
  memberId: string;
  to: string;
  subject: string;
  text: string;
  triggerReason: NotificationTrigger;
}

/** Sends one email (unless disabled in Settings); console mock when SMTP_HOST is unset. Never throws. */
export async function dispatchMemberEmail(p: SendEmailParams): Promise<DeliveryStatus | "DISABLED"> {
  const settings = await prisma.systemSetting.findUnique({ where: { id: "default" }, select: { emailNotificationsEnabled: true } });
  if (!settings?.emailNotificationsEnabled) return "DISABLED";

  let deliveryStatus: DeliveryStatus;
  let providerResponse: string;
  if (!env.SMTP_HOST) {
    console.info(`[EMAIL_MOCK -> ${p.to}] (${p.triggerReason}): ${p.subject}`);
    deliveryStatus = "SENT";
    providerResponse = "MOCK_DELIVERED_OK";
  } else {
    try {
      const info = await getTransport().sendMail({ from: env.SMTP_FROM, to: p.to, subject: p.subject, text: p.text });
      deliveryStatus = info.rejected.length === 0 ? "SENT" : "FAILED";
      providerResponse = String(info.response ?? info.messageId).slice(0, 2000);
    } catch (err) {
      deliveryStatus = "FAILED";
      providerResponse = err instanceof Error ? err.message : "UNKNOWN_EMAIL_ERROR";
    }
  }
  await prisma.notificationLog.create({
    data: { memberId: p.memberId, channel: "EMAIL", recipientAddress: p.to, subject: p.subject, messageBody: p.text, triggerReason: p.triggerReason, deliveryStatus, providerResponse },
  });
  return deliveryStatus;
}
