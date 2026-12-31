import { AlertDialog as BaseAlertDialog } from "@base-ui/react/alert-dialog";
import { Button } from "./Button";

export interface AlertDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel: string;
  danger?: boolean;
  pending?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function AlertDialog(props: AlertDialogProps) {
  return (
    <BaseAlertDialog.Root
      open={props.open}
      onOpenChange={() => {
        props.onOpenChange(false);
        props.onCancel();
      }}
    >
      <BaseAlertDialog.Portal>
        <BaseAlertDialog.Backdrop className="fixed inset-0 bg-fg/40" />
        <BaseAlertDialog.Viewport className="fixed inset-0 grid place-items-center p-4">
          <BaseAlertDialog.Popup className="w-full max-w-md rounded-[14px] border border-danger-border bg-danger-soft p-4 text-on-surface">
            <span className="block font-mono text-[9px] leading-3 tracking-px text-danger-fg">
              ALERT DIALOG · DELETE SESSION
            </span>
            <BaseAlertDialog.Title className="m-0 mt-2 font-sans text-[14px] font-normal leading-5 text-fg">
              {props.title}
            </BaseAlertDialog.Title>
            <BaseAlertDialog.Description className="mt-1 text-[11.5px] leading-[17px] text-muted-fg">
              {props.description}
            </BaseAlertDialog.Description>
            <div className="mt-[10px] flex justify-start gap-2">
              <Button
                variant="ghost"
                size="sm"
                disabled={props.pending === true}
                onClick={props.onCancel}
              >
                {props.cancelLabel}
              </Button>
              <Button
                variant={props.danger ? "danger-solid" : "primary"}
                size="sm"
                loading={props.pending === true}
                onClick={props.onConfirm}
              >
                {props.confirmLabel}
              </Button>
            </div>
          </BaseAlertDialog.Popup>
        </BaseAlertDialog.Viewport>
      </BaseAlertDialog.Portal>
    </BaseAlertDialog.Root>
  );
}
