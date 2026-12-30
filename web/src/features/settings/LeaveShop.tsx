import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { useNavigate } from "react-router";
import { Button } from "../../components/ui/Button.tsx";
import { ConfirmDialog } from "../../components/ui/ConfirmDialog.tsx";
import { api, ApiError, request, type Schemas } from "../../lib/api.ts";
import { rereadMe, saveMe } from "../../lib/shop.ts";
import { closeTabShop } from "../../lib/tab-shop.ts";

export function LeaveShop({ shop }: { shop: Schemas["ShopOut"] }) {
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const leave = useMutation({
    mutationFn: () =>
      request(api.DELETE("/api/me/shops/{shop_id}", { params: { path: { shop_id: shop.id } } })),
    networkMode: "always",
    onSuccess: async (me) => {
      closeTabShop(queryClient);
      await saveMe(queryClient, me);
      await navigate("/", { replace: true });
    },
    onError: (error) => {
      // The owner removed them first, so the page should show that instead.
      if (error instanceof ApiError && error.code === "NOT_FOUND") void rereadMe(queryClient);
    },
  });

  return (
    <section className="space-y-4">
      <h2 className="text-xl font-semibold">Leave shop</h2>
      <p className="wrap-anywhere text-muted-foreground">
        You’ll stop being a cashier at {shop.shop_name}.
      </p>
      <Button
        ref={opener}
        variant="outline"
        size="large"
        onClick={() => {
          leave.reset();
          setOpen(true);
        }}
      >
        Leave shop
      </Button>
      {open && (
        <ConfirmDialog
          title={`Leave ${shop.shop_name}?`}
          detail="Your access ends at once, and past orders are kept. To come back, you need a new invitation from the owner."
          confirmText="Leave shop"
          busyText="Leaving…"
          cancelText="Stay"
          busy={leave.isPending}
          problem={leave.error && <LeaveProblem error={leave.error} />}
          onConfirm={() => leave.mutate()}
          onCancel={() => setOpen(false)}
          onClosed={() => opener.current?.focus()}
        />
      )}
    </section>
  );
}

function LeaveProblem({ error }: { error: Error }) {
  const offline = error instanceof ApiError && error.code === "NETWORK";
  return (
    <>
      <strong className="font-semibold">You haven’t left.</strong>{" "}
      {offline
        ? "We couldn’t reach the server. Check your connection and try again."
        : "Something went wrong on our side. Try again."}
    </>
  );
}
