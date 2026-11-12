"use client";

import { useLanguage } from "@/components/language-provider";

export function ProfileMoney({ amount }: { amount: string }) {
  return <span className="font-semibold">{useLanguage().formatMoney(amount)}</span>;
}
