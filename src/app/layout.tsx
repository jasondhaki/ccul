import type { Metadata } from "next";
import { cookies } from "next/headers";
import { Inter, Noto_Sans_Bengali } from "next/font/google";
import { LanguageProvider } from "@/components/language-provider";
import { LOCALE_COOKIE, parseLocale } from "@/lib/i18n";
import "./globals.css";

const inter = Inter({ variable: "--font-inter", subsets: ["latin"] });
const notoBengali = Noto_Sans_Bengali({ variable: "--font-bengali", subsets: ["bengali"] });

export const metadata: Metadata = {
  title: "CMCCUL Core Banking",
  description: "Christian Mitobayee Co-operative Credit Union Ltd. — Core Banking & Samiti Management",
};

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const locale = parseLocale((await cookies()).get(LOCALE_COOKIE)?.value);
  return (
    <html lang={locale}>
      <body className={`${inter.variable} ${notoBengali.variable} font-sans text-base tabular-nums antialiased`}>
        <LanguageProvider initialLocale={locale}>{children}</LanguageProvider>
      </body>
    </html>
  );
}
