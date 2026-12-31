import { Toggle as BaseToggle } from "@base-ui/react/toggle";
import type { ReactNode } from "react";

export interface ToggleProps {
  pressed: boolean;
  onPressedChange: (pressed: boolean) => void;
  label: string;
  icon?: ReactNode;
}

export function Toggle({ pressed, onPressedChange, label, icon }: ToggleProps) {
  return (
    <BaseToggle
      pressed={pressed}
      onPressedChange={onPressedChange}
      aria-label={label}
      className={
        icon
          ? "inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full border border-border bg-panel text-fg hover:bg-surface-2 aria-pressed:bg-accent-soft"
          : "inline-flex min-h-8 cursor-pointer items-center gap-2 rounded-control border border-border bg-surface px-3 text-on-surface aria-pressed:bg-accent aria-pressed:text-on-accent"
      }
    >
      {icon}
      {icon ? null : label}
    </BaseToggle>
  );
}
