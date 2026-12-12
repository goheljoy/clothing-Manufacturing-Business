"use client";

import React from "react";
import { Loader2, X } from "lucide-react";
import { clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: (string | undefined | null | false)[]) {
  return twMerge(clsx(inputs));
}

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary" | "outline" | "danger" | "ghost" | "success";
  size?: "sm" | "md" | "lg";
  loading?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = "primary", size = "md", loading, disabled, children, ...props }, ref) => {
    const variants = {
      primary:
        "bg-[#141517] text-white hover:bg-[#27292d] dark:bg-[#f4f5f6] dark:text-[#141517] dark:hover:bg-[#e2e5e9] shadow-xs",
      secondary:
        "bg-[#eef0f2] text-[#141517] hover:bg-[#e2e5e9] dark:bg-[#23262d] dark:text-[#f4f5f6] dark:hover:bg-[#2c303a]",
      outline:
        "border border-[#d1d5db] bg-white text-[#141517] hover:bg-[#f5f6f7] dark:border-[#2e323b] dark:bg-[#16181c] dark:text-[#f4f5f6] dark:hover:bg-[#1f2228]",
      danger:
        "bg-[#dc2626] text-white hover:bg-[#b91c1c] shadow-xs",
      success:
        "bg-[#16a34a] text-white hover:bg-[#15803d] shadow-xs",
      ghost:
        "bg-transparent text-[#5a6069] hover:bg-[#eef0f2] hover:text-[#141517] dark:text-[#9ca3af] dark:hover:bg-[#23262d] dark:hover:text-white",
    };

    const sizes = {
      sm: "h-8 px-3 text-xs rounded-md",
      md: "h-10 px-4 text-sm rounded-lg",
      lg: "h-11 px-5 text-base rounded-lg",
    };

    return (
      <button
        ref={ref}
        disabled={disabled || loading}
        className={cn(
          "inline-flex items-center justify-center gap-2 font-medium transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed",
          variants[variant],
          sizes[size],
          className
        )}
        {...props}
      >
        {loading && <Loader2 className="h-4 w-4 animate-spin" />}
        {children}
      </button>
    );
  }
);
Button.displayName = "Button";

export function Card({
  className,
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        "rounded-xl border border-[#e2e5e9] bg-white shadow-xs dark:border-[#272b33] dark:bg-[#16181c]",
        className
      )}
    >
      {children}
    </div>
  );
}

export function CardHeader({
  title,
  subtitle,
  action,
  className,
}: {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-wrap items-center justify-between gap-3 border-b border-[#e2e5e9] px-5 py-4 dark:border-[#272b33]",
        className
      )}
    >
      <div>
        <h3 className="text-base font-semibold text-[#141517] dark:text-[#f4f5f6]">{title}</h3>
        {subtitle && (
          <p className="mt-0.5 text-xs text-[#5a6069] dark:text-[#9ca3af]">{subtitle}</p>
        )}
      </div>
      {action && <div className="flex items-center gap-2">{action}</div>}
    </div>
  );
}

export function Label({
  children,
  required,
  htmlFor,
  className,
}: {
  children: React.ReactNode;
  required?: boolean;
  htmlFor?: string;
  className?: string;
}) {
  return (
    <label
      htmlFor={htmlFor}
      className={cn(
        "mb-1.5 block text-sm font-medium text-[#141517] dark:text-[#e5e7eb]",
        className
      )}
    >
      {children}
      {required && <span className="ml-1 text-[#dc2626]">*</span>}
    </label>
  );
}

export const Input = React.forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement>
>(({ className, ...props }, ref) => (
  <input
    ref={ref}
    className={cn(
      "h-10 w-full rounded-lg border border-[#d1d5db] bg-white px-3 text-sm text-[#141517] placeholder:text-[#9ca3af] focus:border-[#141517] focus:outline-none focus:ring-2 focus:ring-[#141517]/10 disabled:bg-[#f5f6f7] dark:border-[#2e323b] dark:bg-[#0d0e10] dark:text-[#f4f5f6] dark:focus:border-[#f4f5f6]",
      className
    )}
    {...props}
  />
));
Input.displayName = "Input";

export const Select = React.forwardRef<
  HTMLSelectElement,
  React.SelectHTMLAttributes<HTMLSelectElement>
>(({ className, children, ...props }, ref) => (
  <select
    ref={ref}
    className={cn(
      "h-10 w-full rounded-lg border border-[#d1d5db] bg-white px-3 text-sm text-[#141517] focus:border-[#141517] focus:outline-none focus:ring-2 focus:ring-[#141517]/10 disabled:bg-[#f5f6f7] dark:border-[#2e323b] dark:bg-[#0d0e10] dark:text-[#f4f5f6] dark:focus:border-[#f4f5f6]",
      className
    )}
    {...props}
  >
    {children}
  </select>
));
Select.displayName = "Select";

export const Textarea = React.forwardRef<
  HTMLTextAreaElement,
  React.TextareaHTMLAttributes<HTMLTextAreaElement>
>(({ className, ...props }, ref) => (
  <textarea
    ref={ref}
    className={cn(
      "w-full rounded-lg border border-[#d1d5db] bg-white p-3 text-sm text-[#141517] placeholder:text-[#9ca3af] focus:border-[#141517] focus:outline-none focus:ring-2 focus:ring-[#141517]/10 disabled:bg-[#f5f6f7] dark:border-[#2e323b] dark:bg-[#0d0e10] dark:text-[#f4f5f6] dark:focus:border-[#f4f5f6]",
      className
    )}
    {...props}
  />
));
Textarea.displayName = "Textarea";

export function Badge({
  children,
  variant = "neutral",
  className,
}: {
  children: React.ReactNode;
  variant?: "neutral" | "success" | "danger" | "warning" | "info";
  className?: string;
}) {
  const styles = {
    neutral: "bg-[#eef0f2] text-[#374151] dark:bg-[#23262d] dark:text-[#d1d5db]",
    success: "bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800",
    danger: "bg-red-50 text-red-700 border border-red-200 dark:bg-red-950/50 dark:text-red-300 dark:border-red-800",
    warning: "bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800",
    info: "bg-blue-50 text-blue-700 border border-blue-200 dark:bg-blue-950/50 dark:text-blue-300 dark:border-blue-800",
  };
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium",
        styles[variant],
        className
      )}
    >
      {children}
    </span>
  );
}

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  maxWidth = "max-w-2xl",
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  maxWidth?: string;
  children: React.ReactNode;
}) {
  if (!open) return null;
  return (
    <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[1px]">
      <div
        className={cn(
          "max-h-[92vh] w-full overflow-hidden rounded-xl border border-[#e2e5e9] bg-white shadow-xl dark:border-[#272b33] dark:bg-[#16181c]",
          maxWidth
        )}
      >
        <div className="flex items-center justify-between border-b border-[#e2e5e9] px-5 py-4 dark:border-[#272b33]">
          <div>
            <h3 className="text-lg font-semibold text-[#141517] dark:text-[#f4f5f6]">{title}</h3>
            {subtitle && (
              <p className="text-xs text-[#5a6069] dark:text-[#9ca3af]">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#5a6069] hover:bg-[#eef0f2] dark:text-[#9ca3af] dark:hover:bg-[#23262d]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="max-h-[calc(92vh-72px)] overflow-y-auto p-5">{children}</div>
      </div>
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
      <p className="text-sm font-semibold text-[#141517] dark:text-[#f4f5f6]">{title}</p>
      {description && (
        <p className="mt-1 max-w-md text-xs text-[#5a6069] dark:text-[#9ca3af]">{description}</p>
      )}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function StatusAlert({
  type = "error",
  message,
  onClose,
}: {
  type?: "error" | "success" | "warning" | "info";
  message: string | null;
  onClose?: () => void;
}) {
  if (!message) return null;
  const styles = {
    error: "border-red-200 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950/60 dark:text-red-200",
    success: "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-200",
    warning: "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950/60 dark:text-amber-200",
    info: "border-blue-200 bg-blue-50 text-blue-800 dark:border-blue-900 dark:bg-blue-950/60 dark:text-blue-200",
  };
  return (
    <div className={cn("flex items-center justify-between gap-3 rounded-lg border px-4 py-3 text-sm", styles[type])}>
      <span>{message}</span>
      {onClose && (
        <button type="button" onClick={onClose} className="opacity-70 hover:opacity-100">
          <X className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}
