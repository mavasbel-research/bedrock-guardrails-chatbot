import { Popover as BasePopover } from "@base-ui/react/popover";
import type { ReactNode } from "react";

export interface PopoverProps {
  trigger: ReactNode;
  title: string;
  children: ReactNode;
}

export function Popover({ trigger, title, children }: PopoverProps) {
  return (
    <BasePopover.Root>
      <BasePopover.Trigger className="inline-flex h-8 cursor-pointer items-center rounded-[16px] border border-border bg-surface px-3 text-xs text-on-surface">
        {trigger}
      </BasePopover.Trigger>
      <BasePopover.Portal>
        <BasePopover.Positioner sideOffset={6}>
          <BasePopover.Popup className="rounded-[10px] border border-border bg-surface p-3 text-on-surface shadow-lg">
            <BasePopover.Title className="font-mono text-xs font-normal text-muted-fg">
              {title}
            </BasePopover.Title>
            <BasePopover.Description className="text-xs">
              {children}
            </BasePopover.Description>
          </BasePopover.Popup>
        </BasePopover.Positioner>
      </BasePopover.Portal>
    </BasePopover.Root>
  );
}
