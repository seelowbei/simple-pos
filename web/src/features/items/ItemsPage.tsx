import { Package, Search } from "lucide-react";
import { useEffect, useRef, useState, type RefObject } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { PhoneMenuHeader } from "../../components/layout/PhoneMenuHeader.tsx";
import { StateMessage } from "../../components/StateMessage.tsx";
import { Button } from "../../components/ui/Button.tsx";
import { Input } from "../../components/ui/controls.tsx";
import { Notice } from "../../components/ui/Notice.tsx";
import { cn } from "../../lib/cn.ts";
import { EditorPanel } from "./EditorPanel.tsx";
import { adviceFor, MAX_ACTIVE_ITEMS } from "./item-form.ts";
import { itemLink, NEW_ITEM } from "./item-link.ts";
import { ItemEditor } from "./ItemEditor.tsx";
import { ItemList, ItemListLoading } from "./ItemList.tsx";
import { useItems, type Item } from "./items-api.ts";

export default function ItemsPage() {
  const { data: items, error, isFetching, refetch } = useItems();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [search, setSearch] = useState("");
  const [message, setMessage] = useState("");
  const list = useRef<HTMLElement>(null);

  const openId = params.get("item");
  const openItem = items?.find((item) => item.id === openId) ?? null;
  const editing = openId === NEW_ITEM || (openId !== null && items !== undefined);
  useFocusOnClose(list, editing ? openId : null);

  const add = () => {
    setMessage("");
    void navigate(itemLink(NEW_ITEM), { replace: editing });
  };
  const close = () => void navigate("/items", { replace: true });
  const clearSearch = () => {
    setSearch("");
    list.current?.querySelector("input")?.focus();
  };

  const text = search.trim();
  const found = items?.filter(matches(text)) ?? [];
  const isEmpty = items?.length === 0;
  const isFull = (items?.filter(({ active }) => active).length ?? 0) >= MAX_ACTIVE_ITEMS;

  const content = () => {
    if (!items) {
      if (!error) return <ItemListLoading />;
      return (
        <StateMessage
          tone="problem"
          title="Items didn’t load"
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
          icon={Package}
          title="Add your first item"
          detail="Items you add appear here, ready to sell."
          action={
            <Button size="large" onClick={add}>
              Add item
            </Button>
          }
        />
      );
    }
    if (found.length === 0) {
      return (
        <StateMessage
          icon={Search}
          title={`No items match “${text}”`}
          detail="Check the spelling, or search by SKU."
          action={
            <Button variant="outline" onClick={clearSearch}>
              Clear search
            </Button>
          }
        />
      );
    }
    return <ItemList items={found} openId={openId} replace={editing} />;
  };

  return (
    <>
      {!editing && <PhoneMenuHeader title="Items" />}
      <main className="flex min-h-0 flex-1">
        <section
          ref={list}
          aria-label="Items"
          className={cn(
            "flex min-w-0 flex-1 flex-col p-4 wide:overflow-y-auto wide:p-6",
            editing && "hidden wide:flex",
          )}
        >
          <div
            className={cn(
              "flex items-center gap-2.5 wide:mb-4 wide:gap-3",
              isEmpty && "hidden wide:flex",
            )}
          >
            <h1 className="mr-auto hidden text-3xl font-semibold wide:block">Items</h1>
            {!isEmpty && (
              <>
                <Input
                  type="search"
                  aria-label="Search name or SKU"
                  placeholder="Search name or SKU"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  className="flex-1 wide:max-w-75"
                />
                <Button size="small" className="min-h-12" onClick={add}>
                  Add item
                </Button>
              </>
            )}
          </div>
          <div role="status" className="sr-only">
            {message}
          </div>
          {isFull && (
            <Notice tone="warning" className="mt-4 wide:mt-0 wide:mb-4">
              <strong>The shop is full.</strong> It has {MAX_ACTIVE_ITEMS} items on sale. Hide one
              to add or show another.
            </Notice>
          )}
          {content()}
        </section>
        {editing &&
          (openItem || openId === NEW_ITEM ? (
            <ItemEditor
              key={openId}
              item={openItem}
              onClose={close}
              onSaved={(item) => {
                setMessage(`${item.name} saved.`);
                close();
              }}
            />
          ) : (
            <EditorPanel key={openId} title="Edit item" onClose={close}>
              <StateMessage
                icon={Search}
                title="We can’t find that item"
                detail="It may be from another shop, or the demo shop may have been reset."
                action={
                  <Button size="large" onClick={close}>
                    Back to items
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

function matches(text: string) {
  const wanted = text.toLowerCase();
  return ({ name, sku }: Item) =>
    name.toLowerCase().includes(wanted) || (sku?.toLowerCase().includes(wanted) ?? false);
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
        closedId === NEW_ITEM
          ? element.textContent === "Add item"
          : element.getAttribute("href") === itemLink(closedId);
      if (opensIt) element.focus();
    }
  }, [list, openId]);
}
