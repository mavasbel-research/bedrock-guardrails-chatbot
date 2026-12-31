import { Toast as BaseToast } from "@base-ui/react/toast";
import type { ReactNode } from "react";

export interface ToastListProps {
  children: ReactNode;
}

export function ToastProvider({ children }: ToastListProps) {
  return (
    <BaseToast.Provider timeout={4000}>
      {children}
      <BaseToast.Viewport className="fixed bottom-4 right-4 z-50 flex flex-col gap-2">
        <ToastList />
      </BaseToast.Viewport>
    </BaseToast.Provider>
  );
}

function ToastList() {
  const { toasts } = BaseToast.useToastManager();
  return toasts.map((toast) => (
    <BaseToast.Root
      key={toast.id}
      toast={toast}
      className="rounded-[12px] border border-border bg-fg px-4 py-3 text-bg shadow-lg"
    >
      <BaseToast.Title className="text-xs">{toast.title}</BaseToast.Title>
    </BaseToast.Root>
  ));
}

export function useToast() {
  return BaseToast.useToastManager();
}
