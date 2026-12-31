import type { ReactNode } from "react";
import { Button, type ButtonVariant } from "./Button";

export interface IconButtonProps {
  label: string;
  icon: ReactNode;
  onClick?: () => void;
  variant?: ButtonVariant;
  disabled?: boolean;
}

export function IconButton({
  label,
  icon,
  onClick,
  variant = "ghost",
  disabled = false,
}: IconButtonProps) {
  return (
    <Button
      variant={variant}
      size="sm"
      aria-label={label}
      disabled={disabled}
      className="h-10 w-10 rounded-full border-transparent bg-transparent px-0 text-muted-fg hover:bg-surface-2"
      onClick={onClick}
    >
      {icon}
    </Button>
  );
}
