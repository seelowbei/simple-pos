import { Check, Search, TicketPercent } from "lucide-react";
import { useEffect, useRef, useState, type RefObject } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { PhoneMenuHeader } from "../../components/layout/PhoneMenuHeader.tsx";
import { StateMessage } from "../../components/StateMessage.tsx";
import { Button } from "../../components/ui/Button.tsx";
import { cn } from "../../lib/cn.ts";
import { EditorPanel } from "./EditorPanel.tsx";
import { adviceFor } from "./promo-form.ts";
import { NEW_PROMO, promoLink } from "./promo-link.ts";
import { PromoEditor } from "./PromoEditor.tsx";
import { PromoList, PromoListLoading } from "./PromoList.tsx";
import { usePromos } from "./promos-api.ts";

export default function PromosPage() {
  const { data: promos, error, isFetching, refetch } = usePromos();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [message, setMessage] = useState("");
  const list = useRef<HTMLElement>(null);

  const openId = params.get("promo");
  const openPromo = promos?.find((promo) => promo.id === openId) ?? null;
  const editing = openId === NEW_PROMO || (openId !== null && promos !== undefined);
  useFocusOnClose(list, editing ? openId : null);

  const add = () => {
    setMessage("");
    void navigate(promoLink(NEW_PROMO), { replace: editing });
  };
  const close = (saved = "") => {
    setMessage(saved);
    void navigate("/promos", { replace: true });
  };

  const isEmpty = promos?.length === 0;

  const content = () => {
    if (!promos) {
      if (!error) return <PromoListLoading />;
      return (
        <StateMessage
          tone="problem"
          title="Promo codes didn’t load"
          detail={adviceFor(error)}
          action={
            <Button size="large" busy={isFetching} onClick={() => void refetch()}>
              Try again
            </Button>
          }
        />
      );
    }
    if (isEmpty) {
      return (
        <StateMessage
          icon={TicketPercent}
          title="Create your first promo code"
          detail="Cashiers enter the code on the sale page to give the discount."
          action={
            <Button size="large" onClick={add}>
              New promo code
            </Button>
          }
        />
      );
    }
    return <PromoList promos={promos} openId={openId} replace={editing} />;
  };

  return (
    <>
      {!editing && <PhoneMenuHeader title="Promos" />}
      <main className="flex min-h-0 flex-1">
        <section
          ref={list}
          aria-label="Promo codes"
          className={cn(
            "flex min-w-0 flex-1 flex-col p-4 wide:overflow-y-auto wide:p-6",
            editing && "hidden wide:flex",
          )}
        >
          <div className="flex items-center gap-3 wide:mb-4 wide:min-h-12">
            <h1 className="mr-auto hidden text-3xl font-semibold wide:block">Promos</h1>
            {!isEmpty && (
              <Button className="mb-2 flex-1 wide:mb-0 wide:flex-none" onClick={add}>
                New promo code
              </Button>
            )}
          </div>
          <div role="status">
            {message && !editing && (
              <p className="my-2 flex items-center gap-2.5 rounded-button bg-good px-3.5 py-3 font-semibold text-good-foreground wide:mt-0 wide:mb-4">
                <Check aria-hidden strokeWidth={2.5} className="size-4 shrink-0" />
                <span className="min-w-0 wrap-anywhere">{message}</span>
              </p>
            )}
          </div>
          {content()}
        </section>
        {editing &&
          (openPromo || openId === NEW_PROMO ? (
            <PromoEditor
              key={openId}
              promo={openPromo}
              takenCodes={promos?.map(({ code }) => code) ?? []}
              onClose={() => close()}
              onSaved={close}
            />
          ) : (
            <EditorPanel key={openId} title="Edit promo code" onClose={() => close()}>
              <StateMessage
                icon={Search}
                title="We can’t find that promo code"
                detail="It may be from another shop, or the demo shop may have been reset."
                action={
                  <Button size="large" onClick={() => close()}>
                    Back to promos
                  </Button>
                }
                className="px-4"
              />
            </EditorPanel>
          ))}
      </main>
    </>
  );
}

function useFocusOnClose(list: RefObject<HTMLElement | null>, openId: string | null) {
  const lastId = useRef(openId);
  useEffect(() => {
    const closedId = lastId.current;
    lastId.current = openId;
    if (openId !== null || closedId === null) return;
    // The table or the list is hidden, and focusing a hidden element does nothing.
    for (const element of list.current?.querySelectorAll<HTMLElement>("a, button") ?? []) {
      const opensIt =
        closedId === NEW_PROMO
          ? element.textContent === "New promo code"
          : element.getAttribute("href") === promoLink(closedId);
      if (opensIt) element.focus();
    }
  }, [list, openId]);
}
