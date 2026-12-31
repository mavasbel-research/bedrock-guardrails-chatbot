import { Collapsible } from "@base-ui/react/collapsible";
import type { ReactNode } from "react";

export interface CollapseProps {
  trigger: string;
  defaultOpen?: boolean;
  children: ReactNode;
}

export function Collapse({
  trigger,
  defaultOpen = false,
  children,
}: CollapseProps) {
  return (
    <Collapsible.Root defaultOpen={defaultOpen}>
      <Collapsible.Trigger className="inline-flex h-8 cursor-pointer items-center gap-2 rounded-[16px] border border-border bg-surface px-3 text-xs text-on-surface">
        {trigger}
      </Collapsible.Trigger>
      <Collapsible.Panel>{children}</Collapsible.Panel>
    </Collapsible.Root>
  );
}
