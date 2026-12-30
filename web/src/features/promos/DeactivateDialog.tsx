import { AlertDialog } from "radix-ui";
import { Button } from "../../components/ui/Button.tsx";

type DeactivateDialogProps = {
  code: string;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  onClosed: () => void;
};

export function DeactivateDialog({
  code,
  busy,
  onConfirm,
  onCancel,
  onClosed,
}: DeactivateDialogProps) {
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
            Deactivate {code}?
          </AlertDialog.Title>
          <AlertDialog.Description className="mt-1 text-muted-foreground">
            Customers can’t use it on new sales. You can’t turn it back on.
          </AlertDialog.Description>
          <div className="mt-5 flex flex-col gap-2.5">
            <Button busy={busy} onClick={onConfirm}>
              {busy ? "Deactivating…" : "Deactivate code"}
            </Button>
            <AlertDialog.Cancel asChild>
              <Button variant="outline">Keep code</Button>
            </AlertDialog.Cancel>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
