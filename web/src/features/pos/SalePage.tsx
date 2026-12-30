import { useLayoutEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router";
import { BottomBar } from "../../components/layout/BottomBar.tsx";
import { PhoneHeader, PhoneHeaderAction } from "../../components/layout/PhoneHeader.tsx";
import { PhoneMenuHeader } from "../../components/layout/PhoneMenuHeader.tsx";
import { SidePanel, SplitLayout } from "../../components/layout/SplitLayout.tsx";
import { Button } from "../../components/ui/Button.tsx";
import { buttonVariants } from "../../components/ui/button-variants.ts";
import { cn } from "../../lib/cn.ts";
import { formatCents } from "../../lib/money.ts";
import { clearCart } from "./cart.ts";
import { SaleBreakdown, SaleDetails, SaleTotal } from "./CurrentSale.tsx";
import { ItemPicker } from "./ItemPicker.tsx";
import { useIsWide } from "./use-is-wide.ts";
import { useItems, usePay, useSale, type ItemsQuery, type Payment, type Sale } from "./use-sale.ts";

export default function SalePage() {
  const wide = useIsWide();
  const [search, setSearch] = useState("");
  const items = useItems();
  const sale = useSale(items);
  const payment = usePay();
  const Layout = wide ? WideSale : NarrowSale;
  return (
    <Layout items={items} sale={sale} payment={payment} search={search} onSearch={setSearch} />
  );
}

type LayoutProps = {
  items: ItemsQuery;
  sale: Sale;
  payment: Payment;
  search: string;
  onSearch: (search: string) => void;
};

function WideSale({ items, sale, payment, search, onSearch }: LayoutProps) {
  const isEmpty = sale.lines.length === 0;
  return (
    <SplitLayout
      panel={
        <SidePanel
          title="Current sale"
          action={
            !isEmpty && (
              <Button variant="ghost" size="small" disabled={payment.paying} onClick={clearCart}>
                Clear
              </Button>
            )
          }
        >
          <SaleDetails sale={sale} payment={payment} wide />
          <div className="sticky -bottom-6 -mb-6 space-y-3 bg-muted pt-3 pb-6">
            {!isEmpty && <SaleBreakdown sale={sale} />}
            <SaleTotal sale={sale} payment={payment} />
          </div>
        </SidePanel>
      }
    >
      <div inert={payment.paying} className="flex min-h-full flex-col">
        <ItemPicker wide items={items} search={search} onSearch={onSearch} />
      </div>
    </SplitLayout>
  );
}

/** The items and the current sale as separate screens. `/pos?view=sale` is the sale. */
function NarrowSale({ items, sale, payment, search, onSearch }: LayoutProps) {
  const [params] = useSearchParams();
  const showSale = params.get("view") === "sale";
  const openedFromItems = (useLocation().state as { fromItems?: boolean } | null)?.fromItems;
  const navigate = useNavigate();
  const itemsScroll = useRef(0);

  useLayoutEffect(() => {
    document.documentElement.scrollTop = showSale ? 0 : itemsScroll.current;
  }, [showSale]);

  if (!showSale) {
    return (
      <>
        <PhoneMenuHeader />
        <main className="flex flex-1 flex-col p-4 pt-3">
          <ItemPicker wide={false} items={items} search={search} onSearch={onSearch} />
        </main>
        {sale.count > 0 && (
          <BottomBar>
            <Link
              to="/pos?view=sale"
              state={{ fromItems: true }}
              onClick={() => {
                itemsScroll.current = document.documentElement.scrollTop;
              }}
              className={cn(buttonVariants({ size: "large" }), "w-full justify-between")}
            >
              <span>
                View sale, {sale.count} {sale.count === 1 ? "item" : "items"}
              </span>{" "}
              <BarTotal sale={sale} />
            </Link>
          </BottomBar>
        )}
      </>
    );
  }

  const back = () => void (openedFromItems ? navigate(-1) : navigate("/pos", { replace: true }));
  const isEmpty = sale.lines.length === 0;
  return (
    <>
      <PhoneHeader title="Current sale" onBack={payment.paying ? undefined : back}>
        {!isEmpty && !payment.paying && (
          <PhoneHeaderAction
            onClick={() => {
              clearCart();
              back();
            }}
          >
            Clear
          </PhoneHeaderAction>
        )}
      </PhoneHeader>
      <main className="flex flex-1 flex-col p-4 pt-3">
        <SaleDetails sale={sale} payment={payment} wide={false} />
        {!isEmpty && <SaleBreakdown sale={sale} />}
      </main>
      <BottomBar>
        <SaleTotal sale={sale} payment={payment} />
      </BottomBar>
    </>
  );
}

function BarTotal({ sale: { status, totals } }: { sale: Sale }) {
  if (status === "problems") return <span>Needs changes</span>;
  if (!totals) return null;
  return (
    <span className={cn("text-xl tabular-nums", status === "updating" && "opacity-70")}>
      {formatCents(totals.total_cents)}
    </span>
  );
}
