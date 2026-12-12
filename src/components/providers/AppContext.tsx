"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { SupportedLanguage, t as translate } from "@/lib/i18n";
import { PermissionKey, UserPermissions } from "@/lib/permissions";

export interface ClientUser {
  id: string;
  userId: string;
  name: string;
  mobile: string | null;
  role: "ADMIN" | "STAFF";
  permissions: UserPermissions;
  language: SupportedLanguage;
  theme: "light" | "dark";
}

export interface ClientCompanySettings {
  companyName: string;
  logoFileId: string | null;
  address: string;
  mobile: string;
  gstin: string | null;
  activeFinancialYear: string;
  challanPrefix: string;
  challanPadding: number;
  printPaperSize: string;
  printCopies: string;
  printFooterNote: string;
  showGstinOnPrint: boolean;
  allowNegativeStock: boolean;
}

interface AppContextValue {
  user: ClientUser | null;
  company: ClientCompanySettings | null;
  loading: boolean;
  language: SupportedLanguage;
  theme: "light" | "dark";
  t: (key: string) => string;
  can: (perm: PermissionKey) => boolean;
  setLanguage: (lang: SupportedLanguage) => Promise<void>;
  toggleTheme: () => Promise<void>;
  refreshSession: () => Promise<void>;
}

const AppContext = createContext<AppContextValue>({
  user: null,
  company: null,
  loading: true,
  language: "en",
  theme: "light",
  t: (k) => k,
  can: () => false,
  setLanguage: async () => {},
  toggleTheme: async () => {},
  refreshSession: async () => {},
});

export function AppProvider({
  initialUser,
  initialCompany,
  children,
}: {
  initialUser: ClientUser | null;
  initialCompany: ClientCompanySettings | null;
  children: React.ReactNode;
}) {
  const [user, setUser] = useState<ClientUser | null>(initialUser);
  const [company, setCompany] = useState<ClientCompanySettings | null>(initialCompany);
  const [loading, setLoading] = useState(false);
  const [language, setLanguageState] = useState<SupportedLanguage>(
    initialUser?.language ?? "en"
  );
  const [theme, setThemeState] = useState<"light" | "dark">(
    initialUser?.theme ?? "light"
  );

  useEffect(() => {
    const root = document.documentElement;
    if (theme === "dark") {
      root.classList.add("dark");
    } else {
      root.classList.remove("dark");
    }
  }, [theme]);

  const refreshSession = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/auth/me", { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        setUser(data.user);
        setCompany(data.company);
        if (data.user?.language) setLanguageState(data.user.language);
        if (data.user?.theme) setThemeState(data.user.theme);
      } else {
        setUser(null);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  const setLanguage = useCallback(async (lang: SupportedLanguage) => {
    setLanguageState(lang);
    await fetch("/api/auth/preferences", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ language: lang }),
    }).catch(() => {});
  }, []);

  const toggleTheme = useCallback(async () => {
    const next = theme === "light" ? "dark" : "light";
    setThemeState(next);
    await fetch("/api/auth/preferences", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ theme: next }),
    }).catch(() => {});
  }, [theme]);

  const t = useCallback((key: string) => translate(language, key), [language]);

  const can = useCallback(
    (perm: PermissionKey) => {
      if (!user) return false;
      if (user.role === "ADMIN") return true;
      return Boolean(user.permissions?.[perm]);
    },
    [user]
  );

  return (
    <AppContext.Provider
      value={{
        user,
        company,
        loading,
        language,
        theme,
        t,
        can,
        setLanguage,
        toggleTheme,
        refreshSession,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  return useContext(AppContext);
}
