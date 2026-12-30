import { ChevronRight } from "lucide-react";
import { Navigate, useOutletContext } from "react-router";
import { DeleteAccount } from "../../components/DeleteAccount.tsx";
import { Button } from "../../components/ui/Button.tsx";
import { Notice } from "../../components/ui/Notice.tsx";
import { homePath, ownsShop, type Me } from "../../lib/shop.ts";
import { PersonPage } from "./PersonPage.tsx";
import { adviceFor, useCreateShop, useOpenShop } from "./shops-api.ts";

export default function StartPage() {
  const me = useOutletContext<Me>();
  const open = useOpenShop();
  const create = useCreateShop();
  const busy = open.isPending || create.isPending;
  const error = open.error ?? create.error;
  const hasShops = me.shops.length > 0;

  if (homePath(me) !== "/start") return <Navigate to={homePath(me)} replace />;
  return (
    <PersonPage
      title={hasShops ? "Choose a shop" : "You’re not in a shop"}
      email={me.email}
      footer={<DeleteAccount me={me} quiet />}
    >
      {error && !busy && (
        <Notice tone="problem">
          <strong className="font-semibold">The shop didn’t open.</strong> {adviceFor(error)}
        </Notice>
      )}
      {hasShops ? (
        <ul className="space-y-3">
          {me.shops.map(({ id, shop_name, role }) => (
            <li key={id}>
              <Button
                variant="muted"
                busy={busy}
                className="min-h-17 w-full justify-start gap-3 py-2.5 text-left"
                onClick={() => {
                  create.reset();
                  open.mutate(id);
                }}
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-lg leading-snug wrap-anywhere">{shop_name}</span>{" "}
                  <span className="block text-[15px] font-normal text-muted-foreground">
                    {role === "owner" ? "Your shop" : "Cashier"}
                  </span>
                </span>
                <ChevronRight aria-hidden className="size-5" />
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-muted-foreground">
          Create your own, or ask a shop owner to invite the address below.
        </p>
      )}
      {!ownsShop(me) && (
        <Button
          size="large"
          variant={hasShops ? "outline" : "primary"}
          className="w-full"
          busy={busy}
          onClick={() => {
            open.reset();
            create.mutate();
          }}
        >
          {create.isPending ? "Creating your shop…" : "Create your own shop"}
        </Button>
      )}
    </PersonPage>
  );
}
