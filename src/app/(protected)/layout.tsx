import React from "react";
import { redirect } from "next/navigation";
import { AppProvider } from "@/components/providers/AppContext";
import { AppShell } from "@/components/layout/AppShell";
import { getSessionUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export default async function ProtectedLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await getSessionUser();
  if (!user) {
    redirect("/login");
  }

  const company = await prisma.companySettings.findUnique({
    where: { id: "default" },
  });

  return (
    <AppProvider
      initialUser={user}
      initialCompany={
        company
          ? {
              companyName: company.companyName,
              logoFileId: company.logoFileId,
              address: company.address,
              mobile: company.mobile,
              gstin: company.gstin,
              activeFinancialYear: company.activeFinancialYear,
              challanPrefix: company.challanPrefix,
              challanPadding: company.challanPadding,
              printPaperSize: company.printPaperSize,
              printCopies: company.printCopies,
              printFooterNote: company.printFooterNote,
              showGstinOnPrint: company.showGstinOnPrint,
              allowNegativeStock: company.allowNegativeStock,
            }
          : null
      }
    >
      <AppShell>{children}</AppShell>
    </AppProvider>
  );
}
