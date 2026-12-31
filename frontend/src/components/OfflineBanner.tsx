import { Warning } from "@phosphor-icons/react";
import { Button } from "./ui";

export interface OfflineBannerProps {
  visible: boolean;
  detail: string;
  onRetry: () => void;
}

export function OfflineBanner(props: OfflineBannerProps) {
  if (!props.visible) {
    return null;
  }
  return (
    <div
      id="offline-banner"
      role="alert"
      className="mx-auto mt-4 flex min-h-[52px] w-full max-w-[660px] items-center gap-[10px] rounded-[14px] border border-danger-border bg-danger-soft px-[14px] text-on-surface"
    >
      <Warning
        className="flex-none text-danger-fg"
        size={18}
        aria-hidden="true"
      />
      <div className="flex min-w-0 flex-1 flex-col gap-px">
        <p className="m-0 text-[12px] leading-[18px] text-fg">
          Could not reach the server
        </p>
        <p className="m-0 font-mono text-[9.5px] leading-3 text-danger-fg">
          {props.detail}
        </p>
      </div>
      <Button
        id="retry-connection"
        variant="ghost"
        size="sm"
        className="border-danger-border bg-surface text-danger-fg"
        onClick={props.onRetry}
      >
        Retry
      </Button>
    </div>
  );
}
