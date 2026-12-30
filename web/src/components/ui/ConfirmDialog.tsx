import { AlertDialog } from "radix-ui";
import type { ReactNode } from "react";
import { Button } from "./Button.tsx";
import { Notice } from "./Notice.tsx";

type ConfirmDialogProps = {
  title: string;
  detail: ReactNode;
  confirmText: string;
  cancelText: string;
  /** Replaces the confirm text while the action runs, when the dialog also cannot be closed. */
  busyText?: string;
  busy?: boolean;
  problem?: ReactNode;
  onConfirm: () => void;
  onCancel: () => void;
  /** Put the focus back on the button that opened the dialog. */
  onClosed: () => void;
};

export function ConfirmDialog({
  title,
  detail,
  confirmText,
  cancelText,
  busyText = confirmText,
  busy = false,
  problem,
  onConfirm,
  onCancel,
  onClosed,
}: ConfirmDialogProps) {
  return (
    <AlertDialog.Root open onOpenChange={() => !busy && onCancel()}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="fixed inset-0 z-50 bg-black/60" />
        <AlertDialog.Content
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            onClosed();
          }}
          className="fixed top-1/2 left-1/2 z-50 max-h-dvh w-[min(calc(100%-2rem),25rem)] -translate-1/2 overflow-y-auto rounded-tile bg-background p-6"
        >
          <AlertDialog.Title className="text-[22px] font-semibold wrap-anywhere">
            {title}
          </AlertDialog.Title>
          <AlertDialog.Description className="mt-1 wrap-anywhere text-muted-foreground">
            {detail}
          </AlertDialog.Description>
          {problem && (
            <Notice tone="problem" className="mt-4">
              {problem}
            </Notice>
          )}
          <div className="mt-5 flex flex-col gap-2.5">
            <Button busy={busy} onClick={onConfirm}>
              {busy ? busyText : confirmText}
            </Button>
            <AlertDialog.Cancel asChild>
              <Button variant="outline">{cancelText}</Button>
            </AlertDialog.Cancel>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
