import { AlertDialog } from "radix-ui";
import { Button } from "../../components/ui/Button.tsx";
import type { Schemas } from "../../lib/api.ts";
import { formatCents } from "../../lib/money.ts";

type LeaveQrDialogProps = {
  qr: Schemas["SystemQr"];
  onLeave: () => void;
  onStay: () => void;
};

/** The app cannot see a transfer to the shop's own number, so only the cashier can check. */
export function LeaveQrDialog({ qr, onLeave, onStay }: LeaveQrDialogProps) {
  return (
    <AlertDialog.Root open onOpenChange={onStay}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="fixed inset-0 z-50 bg-black/60" />
        <AlertDialog.Content className="fixed top-1/2 left-1/2 z-50 max-h-dvh w-[min(calc(100%-2rem),25rem)] -translate-1/2 overflow-y-auto rounded-tile bg-background p-6">
          <AlertDialog.Title className="text-[22px] font-semibold">
            Did a transfer arrive?
          </AlertDialog.Title>
          <AlertDialog.Description className="mt-1 text-muted-foreground">
            Check your bank app for {formatCents(qr.amount_cents)} with reference{" "}
            <span className="whitespace-nowrap">{qr.reference}</span>. If it arrived, go back and
            press “Payment received”.
          </AlertDialog.Description>
          <div className="mt-5 flex flex-col gap-2.5">
            <AlertDialog.Cancel asChild>
              <Button>Go back to the QR</Button>
            </AlertDialog.Cancel>
            <Button variant="outline" onClick={onLeave}>
              No transfer arrived
            </Button>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
