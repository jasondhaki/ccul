import type { Metadata } from "next";
import { Inter, Noto_Sans_Bengali } from "next/font/google";
import "./globals.css";

const inter = Inter({ variable: "--font-sans", subsets: ["latin"] });
const notoBengali = Noto_Sans_Bengali({ variable: "--font-bengali", subsets: ["bengali"] });

export const metadata: Metadata = {
  title: "CMCCUL Core Banking",
  description: "Christian Mitobayee Co-operative Credit Union Ltd. — Core Banking & Samiti Management",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className={`${inter.variable} ${notoBengali.variable} font-sans tabular-nums antialiased`}>
        {children}
      </body>
    </html>
  );
}
