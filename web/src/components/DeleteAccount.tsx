import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AlertDialog } from "radix-ui";
import { useRef, useState, type FormEvent } from "react";
import { useNavigate } from "react-router";
import { api, ApiError, request } from "../lib/api.ts";
import { cn } from "../lib/cn.ts";
import { ownsShop, type Me } from "../lib/shop.ts";
import { signOutKey } from "./layout/use-sign-out.ts";
import { Button } from "./ui/Button.tsx";
import { Input } from "./ui/controls.tsx";
import { Field } from "./ui/Field.tsx";
import { Notice } from "./ui/Notice.tsx";

const CONFIRMATION = "DELETE";

function consequences(me: Me) {
  if (ownsShop(me)) {
    return {
      summary: "Deletes your own shop and everything in it. This can’t be undone.",
      detail:
        "This permanently deletes your own shop, items, promo codes, orders, refunds and invoices. Invoice links your customers have will stop working. Save any records you need first.",
    };
  }
  if (me.shops.length > 0) {
    return {
      summary: "Deletes your account and takes you out of every shop. This can’t be undone.",
      detail:
        "You lose access to every shop at once. The shops keep the orders you took, without your email address.",
    };
  }
  return {
    summary: "Deletes your account for good. This can’t be undone.",
    detail: "Any shop you worked in keeps the orders you took, without your email address.",
  };
}

type DeleteAccountProps = {
  me: Me;
  /** For a page where deleting is not one of the main actions. */
  quiet?: boolean;
};

export function DeleteAccount({ me, quiet }: DeleteAccountProps) {
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);

  return (
    <section className={quiet ? "space-y-3" : "space-y-4"}>
      <h2 className={cn("font-semibold", !quiet && "text-xl")}>Delete account</h2>
      <p className="text-muted-foreground">{consequences(me).summary}</p>
      <Button
        ref={opener}
        variant="outline"
        size={quiet ? "small" : "large"}
        onClick={() => setOpen(true)}
      >
        Delete account
      </Button>
      {open && (
        <DeleteDialog
          me={me}
          onCancel={() => setOpen(false)}
          onClosed={() => opener.current?.focus()}
        />
      )}
    </section>
  );
}

type DeleteDialogProps = { me: Me; onCancel: () => void; onClosed: () => void };

function DeleteDialog({ me, onCancel, onClosed }: DeleteDialogProps) {
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string>();
  const input = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const remove = useMutation({
    // Shared with "Sign out", so requests refused in the meantime do not say "signed out".
    mutationKey: signOutKey,
    mutationFn: () => request(api.DELETE("/api/me", { body: { confirm: CONFIRMATION } })),
    networkMode: "always",
    onSuccess: async () => {
      sessionStorage.clear();
      await navigate("/login", { replace: true, state: { accountDeleted: true } });
      queryClient.clear();
    },
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    if (remove.isPending) return;
    if (typed.trim() !== CONFIRMATION) {
      setError(`Type ${CONFIRMATION} in capital letters.`);
      input.current?.focus();
      return;
    }
    remove.mutate();
  }

  return (
    <AlertDialog.Root open onOpenChange={() => !remove.isPending && onCancel()}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="fixed inset-0 z-50 bg-black/60" />
        <AlertDialog.Content
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            onClosed();
          }}
          className="fixed top-1/2 left-1/2 z-50 max-h-dvh w-[min(calc(100%-2rem),27rem)] -translate-1/2 overflow-y-auto rounded-tile bg-background p-6"
        >
          <AlertDialog.Title className="text-[22px] font-semibold">
            Delete your account?
          </AlertDialog.Title>
          <AlertDialog.Description className="mt-1 text-muted-foreground">
            {consequences(me).detail}
          </AlertDialog.Description>
          <form noValidate onSubmit={submit} className="mt-5 space-y-5">
            <Field label={`Type ${CONFIRMATION} to confirm`} error={error}>
              {(control) => (
                <Input
                  {...control}
                  ref={input}
                  autoComplete="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                  value={typed}
                  readOnly={remove.isPending}
                  onChange={(event) => {
                    setTyped(event.target.value);
                    setError(undefined);
                  }}
                />
              )}
            </Field>
            {remove.isError && (
              <Notice tone="problem">
                <strong>Not deleted.</strong> {deleteProblem(remove.error)}
              </Notice>
            )}
            <div className="flex flex-col gap-2.5">
              <Button type="submit" busy={remove.isPending}>
                {remove.isPending ? "Deleting…" : "Delete account permanently"}
              </Button>
              <AlertDialog.Cancel asChild>
                <Button variant="outline">Keep account</Button>
              </AlertDialog.Cancel>
            </div>
          </form>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}

function deleteProblem(error: Error): string {
  switch (error instanceof ApiError ? error.code : "UNKNOWN") {
    case "NETWORK":
      return "We couldn’t reach the server. Check your connection and try again.";
    case "PAYMENTS_PENDING":
      return "A Stripe payment is still open. Finish or cancel that order first.";
    case "DEMO_LOCKED":
      return "The demo shop can’t be deleted.";
    default:
      return "Something went wrong on our side. Try again.";
  }
}
