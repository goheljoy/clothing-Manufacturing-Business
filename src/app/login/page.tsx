"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, Lock, ShieldCheck, User } from "lucide-react";
import { Button, Card, Input, Label, StatusAlert } from "@/components/ui/primitives";

export default function LoginPage() {
  const router = useRouter();
  const [companyName, setCompanyName] = useState("Siddhi Vinayak Creation");
  const [logoFileId, setLogoFileId] = useState<string | null>(null);

  const [userId, setUserId] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/auth/branding")
      .then((r) => r.json())
      .then((d) => {
        if (d.companyName) setCompanyName(d.companyName);
        if (d.logoFileId) setLogoFileId(d.logoFileId);
      })
      .catch(() => {});
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: userId.trim(), password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Sign in failed.");
        return;
      }
      router.push("/dashboard");
      router.refresh();
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#f5f6f7] px-4 py-8 dark:bg-[#0d0e10]">
      <div className="w-full max-w-md space-y-6">
        {/* Brand Header */}
        <div className="flex flex-col items-center text-center">
          {logoFileId ? (
            <img
              src={`/api/files/${logoFileId}`}
              alt={companyName}
              className="mb-3 h-16 w-16 rounded-2xl border border-[#e2e5e9] bg-white object-contain p-1.5 shadow-xs"
            />
          ) : (
            <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-[#141517] text-xl font-bold text-white shadow-sm">
              SV
            </div>
          )}
          <h1 className="text-2xl font-bold tracking-tight text-[#141517] dark:text-[#f4f5f6]">
            {companyName}
          </h1>
          <p className="mt-1 text-sm text-[#5a6069] dark:text-[#9ca3af]">
            Private Clothing Manufacturing ERP &amp; Accounting
          </p>
        </div>

        {/* Login Card */}
        <Card className="p-6 sm:p-8">
          <div className="mb-5 flex items-center gap-2 text-sm font-semibold text-[#141517] dark:text-[#f4f5f6]">
            <ShieldCheck className="h-4 w-4 text-emerald-600" />
            <span>Authorized Access Only</span>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <StatusAlert type="error" message={error} onClose={() => setError(null)} />

            <div>
              <Label htmlFor="userId" required>
                User ID
              </Label>
              <div className="relative">
                <User className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9ca3af]" />
                <Input
                  id="userId"
                  type="text"
                  autoComplete="username"
                  placeholder="Enter your User ID (e.g. admin)"
                  className="h-11 pl-10"
                  value={userId}
                  onChange={(e) => setUserId(e.target.value)}
                  required
                />
              </div>
            </div>

            <div>
              <Label htmlFor="password" required>
                Password
              </Label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9ca3af]" />
                <Input
                  id="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  placeholder="Enter your password"
                  className="h-11 pl-10 pr-11"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((s) => !s)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[#5a6069] hover:text-[#141517] dark:text-[#9ca3af] dark:hover:text-white"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <Button type="submit" size="lg" className="w-full" loading={loading}>
              Sign In
            </Button>
          </form>

          <p className="mt-5 border-t border-[#e2e5e9] pt-4 text-center text-xs text-[#5a6069] dark:border-[#272b33] dark:text-[#9ca3af]">
            Protected session-based access. Contact the Administrator if you need a password reset.
          </p>
        </Card>
      </div>
    </div>
  );
}
