import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Siddhi Vinayak Creation — Clothing Manufacturing ERP & Accounting",
  description: "Private ERP & Double-Entry Accounting System for Siddhi Vinayak Creation",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
