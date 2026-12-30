import { AlertDialog } from "radix-ui";
import { Button } from "../../components/ui/Button.tsx";

type DisconnectDialogProps = {
  hasOwnQr: boolean;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  onClosed: () => void;
};

export function DisconnectDialog({
  hasOwnQr,
  busy,
  onConfirm,
  onCancel,
  onClosed,
}: DisconnectDialogProps) {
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
          <AlertDialog.Title className="text-[22px] font-semibold">
            Disconnect Stripe?
          </AlertDialog.Title>
          <AlertDialog.Description className="mt-1 text-muted-foreground">
            {hasOwnQr
              ? "PayNow payments will use your own QR instead."
              : "You won’t be able to take PayNow until you connect again or add your own PayNow details."}{" "}
            Your Stripe account stays open, and you can connect it again later.
          </AlertDialog.Description>
          <div className="mt-5 flex flex-col gap-2.5">
            <Button busy={busy} onClick={onConfirm}>
              {busy ? "Disconnecting…" : "Disconnect Stripe"}
            </Button>
            <AlertDialog.Cancel asChild>
              <Button variant="outline">Keep Stripe</Button>
            </AlertDialog.Cancel>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
