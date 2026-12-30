import { Package, Plus, Search } from "lucide-react";
import { useRef } from "react";
import { Link } from "react-router";
import { ItemImage } from "../../components/ItemImage.tsx";
import { Loading, Skeleton, SkeletonList } from "../../components/Loading.tsx";
import { QuantityStepper } from "../../components/QuantityStepper.tsx";
import { StateMessage } from "../../components/StateMessage.tsx";
import { buttonVariants } from "../../components/ui/button-variants.ts";
import { Button } from "../../components/ui/Button.tsx";
import { Input } from "../../components/ui/controls.tsx";
import { Notice } from "../../components/ui/Notice.tsx";
import type { Schemas } from "../../lib/api.ts";
import {
  addItem,
  MAX_ITEMS,
  MAX_QUANTITY,
  quantityOf,
  setQuantity,
  useCart,
} from "../../lib/cart.ts";
import { cn } from "../../lib/cn.ts";
import { formatCents } from "../../lib/money.ts";
import { useOnline } from "../../lib/online.ts";
import { useShop } from "../../lib/shop.ts";
import type { ItemsQuery } from "./use-sale.ts";

type Item = Schemas["ItemOut"];

const tileGrid = "grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] gap-3";

type ItemPickerProps = {
  items: ItemsQuery;
  wide: boolean;
  search: string;
  onSearch: (search: string) => void;
};

export function ItemPicker({ items: query, wide, search, onSearch }: ItemPickerProps) {
  const { data: items, isPending, isPaused, refetch } = query;
  const loading = isPending && !isPaused;
  const onSale = items?.filter((item) => item.active);

  const searchBox = (loading || (onSale && onSale.length > 0)) && (
    <Input
      type="search"
      aria-label="Search name or SKU"
      placeholder="Search name or SKU"
      autoComplete="off"
      value={search}
      onChange={(event) => onSearch(event.target.value)}
      className={wide ? "h-11 w-75" : "shrink-0"}
    />
  );

  return (
    <div className="flex flex-1 flex-col">
      {wide ? (
        <div className="mb-5 flex min-h-11 items-center justify-between gap-4">
          <h1 className="text-3xl font-semibold">New sale</h1>
          {searchBox}
        </div>
      ) : (
        searchBox
      )}
      {loading ? (
        <Loading label="Loading items" className={wide ? undefined : "mt-1.5"}>
          {wide ? <SkeletonTiles /> : <SkeletonList image />}
        </Loading>
      ) : onSale ? (
        <Items
          wide={wide}
          items={onSale}
          hasHidden={items!.length > 0}
          search={search}
          onClearSearch={() => onSearch("")}
        />
      ) : (
        <ItemsError onRetry={() => void refetch()} />
      )}
    </div>
  );
}

function ItemsError({ onRetry }: { onRetry: () => void }) {
  const online = useOnline();
  const hasSale = useCart().lines.length > 0;
  const cause = online ? "Something went wrong on our side." : "You’re offline.";
  return (
    <StateMessage
      tone="problem"
      title="Items didn’t load"
      detail={hasSale ? `${cause} Your current sale is still here.` : cause}
      action={
        <Button size="large" onClick={onRetry}>
          Try again
        </Button>
      }
    />
  );
}

type ItemsProps = {
  wide: boolean;
  items: Item[];
  hasHidden: boolean;
  search: string;
  onClearSearch: () => void;
};

function Items({ wide, items, hasHidden, search, onClearSearch }: ItemsProps) {
  const cart = useCart();
  const { data: shop } = useShop();
  const isFull = cart.lines.length >= MAX_ITEMS;

  if (items.length === 0 && shop?.role !== "owner") {
    return (
      <StateMessage
        icon={Package}
        title="No items on sale"
        detail={shop && "Ask the shop owner to add items."}
      />
    );
  }
  if (items.length === 0) {
    return (
      <StateMessage
        icon={Package}
        title={hasHidden ? "No items on sale" : "Add your first item"}
        detail={
          hasHidden
            ? "All your items are hidden. Show one again, or add a new one."
            : "Items you add appear here, ready to sell."
        }
        action={
          <Link to="/items" className={buttonVariants({ size: "large" })}>
            {hasHidden ? "Go to Items" : "Add item"}
          </Link>
        }
      />
    );
  }

  const text = search.trim().toLowerCase();
  const matches = items.filter(({ name, sku }) =>
    [name, sku ?? ""].some((value) => value.toLowerCase().includes(text)),
  );
  if (matches.length === 0) {
    return (
      <StateMessage
        icon={Search}
        title={`No items match “${search.trim()}”`}
        detail="Check the spelling, or search by SKU."
        action={
          <Button variant="outline" onClick={onClearSearch}>
            Clear search
          </Button>
        }
      />
    );
  }

  const ItemButton = wide ? ItemTile : ItemRow;
  return (
    <>
      {isFull && (
        <Notice tone="warning" className={wide ? "mb-4" : "mt-3"}>
          A sale can have at most {MAX_ITEMS} different items.
        </Notice>
      )}
      <ul className={wide ? tileGrid : "mt-1.5"}>
        {matches.map((item) => {
          const quantity = quantityOf(cart, item.id);
          const canAdd = quantity > 0 ? quantity < MAX_QUANTITY : !isFull;
          return (
            <li key={item.id}>
              <ItemButton item={item} quantity={quantity} canAdd={canAdd} />
            </li>
          );
        })}
      </ul>
    </>
  );
}

type ItemButtonProps = { item: Item; quantity: number; canAdd: boolean };

function ItemTile({ item, quantity, canAdd }: ItemButtonProps) {
  return (
    <button
      type="button"
      disabled={!canAdd}
      onClick={() => addItem(item.id)}
      className={cn(
        "flex h-full w-full items-center gap-3.5 rounded-tile border border-transparent bg-muted p-2.75 text-left disabled:cursor-not-allowed",
        quantity > 0 && "border-primary",
      )}
    >
      <span className="relative shrink-0">
        <ItemImage name={item.name} src={item.image_url} className="size-18" />
        {quantity > 0 && (
          <span
            aria-hidden
            className="absolute -top-2 -right-2 flex h-7 min-w-7 items-center justify-center rounded-full border-2 border-muted bg-primary px-1.5 text-sm font-semibold text-primary-foreground tabular-nums"
          >
            {quantity}
          </span>
        )}
      </span>
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 font-semibold wrap-anywhere">{item.name}</span>{" "}
        <span className="mt-0.5 flex flex-wrap items-baseline justify-between gap-x-2">
          <span className="text-xl font-semibold tabular-nums">
            {formatCents(item.price_cents)}
          </span>{" "}
          {item.sku && (
            <span className="min-w-0 text-sm wrap-anywhere text-muted-foreground">{item.sku}</span>
          )}
        </span>
        {quantity > 0 && <span className="sr-only">, {quantity} in sale</span>}
      </span>
    </button>
  );
}

function ItemRow({ item, quantity, canAdd }: ItemButtonProps) {
  const addButton = useRef<HTMLButtonElement>(null);
  return (
    <div className="flex items-center gap-3 border-b">
      <button
        ref={addButton}
        type="button"
        disabled={!canAdd}
        onClick={() => addItem(item.id)}
        className="flex min-h-17 min-w-0 flex-1 items-center gap-3 py-1.75 text-left disabled:cursor-not-allowed"
      >
        <ItemImage name={item.name} src={item.image_url} />
        <span className="min-w-0 flex-1">
          <span className="block text-[17px] font-semibold wrap-anywhere">{item.name}</span>{" "}
          <span className="flex flex-wrap items-baseline gap-x-2.5">
            <span className="tabular-nums">{formatCents(item.price_cents)}</span>{" "}
            {item.sku && (
              <span className="min-w-0 text-[15px] wrap-anywhere text-muted-foreground">
                {item.sku}
              </span>
            )}
          </span>
        </span>
        {quantity === 0 && (
          <span
            aria-hidden
            className="flex size-11 shrink-0 items-center justify-center rounded-field bg-muted"
          >
            <Plus className="size-4.5" />
          </span>
        )}
      </button>
      {quantity > 0 && (
        <QuantityStepper
          itemName={item.name}
          value={quantity}
          max={MAX_QUANTITY}
          onChange={(value) => {
            setQuantity(item.id, value);
            if (value === 0) addButton.current?.focus();
          }}
        />
      )}
    </div>
  );
}

function SkeletonTiles() {
  return (
    <div className={tileGrid}>
      {Array.from({ length: 12 }, (_, tile) => (
        <div key={tile} className="flex items-center gap-3.5 rounded-tile bg-muted p-3">
          <Skeleton className="size-18 shrink-0" />
          <div className="flex-1 space-y-2.5">
            <Skeleton className="h-3.5 w-3/5" />
            <Skeleton className="h-4 w-2/5" />
          </div>
        </div>
      ))}
    </div>
  );
}
