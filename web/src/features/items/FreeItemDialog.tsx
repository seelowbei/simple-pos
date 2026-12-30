import { AlertDialog } from "radix-ui";
import { Button } from "../../components/ui/Button.tsx";

type FreeItemDialogProps = {
  onConfirm: () => void;
  onCancel: () => void;
  onClosed: () => void;
};

export function FreeItemDialog({ onConfirm, onCancel, onClosed }: FreeItemDialogProps) {
  return (
    <AlertDialog.Root open onOpenChange={onCancel}>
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
            Save this item at $0.00?
          </AlertDialog.Title>
          <AlertDialog.Description className="mt-1 text-muted-foreground">
            Customers won’t be charged for it.
          </AlertDialog.Description>
          <div className="mt-5 flex flex-col gap-2.5">
            <Button onClick={onConfirm}>Save at $0.00</Button>
            <AlertDialog.Cancel asChild>
              <Button variant="outline">Change price</Button>
            </AlertDialog.Cancel>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
