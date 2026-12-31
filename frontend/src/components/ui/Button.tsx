import { Button as BaseButton } from "@base-ui/react/button";
import type { ComponentProps, ReactNode } from "react";

export type ButtonVariant = "primary" | "ghost" | "danger" | "danger-solid";
export type ButtonSize = "sm" | "md";

export interface ButtonProps extends Omit<
  ComponentProps<typeof BaseButton>,
  "className"
> {
  className?: string;
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  children: ReactNode;
}

const VARIANT: Record<ButtonVariant, string> = {
  primary: "border-fg bg-fg text-on-accent font-medium hover:opacity-90",
  ghost: "border-border bg-surface text-fg hover:bg-surface-2",
  danger: "border-danger-border bg-surface text-danger-fg hover:bg-danger-soft",
  "danger-solid":
    "border-danger-fg bg-danger-fg text-on-danger font-medium hover:opacity-90",
};

const SIZE: Record<ButtonSize, string> = {
  sm: "h-7 px-[13px] text-[11px] font-medium",
  md: "h-10 px-4 text-[13px] font-medium",
};

export function Button({
  variant = "primary",
  size = "md",
  loading = false,
  disabled = false,
  type = "button",
  children,
  className = "",
  ...rest
}: ButtonProps) {
  return (
    <BaseButton
      type={type}
      disabled={disabled || loading}
      aria-busy={loading ? "true" : undefined}
      className={`inline-flex cursor-pointer items-center justify-center gap-2 rounded-[20px] border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring disabled:cursor-not-allowed disabled:opacity-50 ${VARIANT[variant]} ${SIZE[size]} ${className}`}
      {...rest}
    >
      {children}
    </BaseButton>
  );
}
