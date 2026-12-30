import { Check, ChevronDown } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { cn } from "../../lib/cn.ts";
import type { MenuProps } from "./use-menu.ts";
import { useSwitchShop } from "./use-shop-switch.ts";

type ShopSwitcherProps = Pick<MenuProps, "shopName" | "shopId" | "shops"> & {
  className?: string;
  onSwitch?: () => void;
};

export function ShopSwitcher({ shopName, shopId, shops, className, onSwitch }: ShopSwitcherProps) {
  const switchShop = useSwitchShop();
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger
        aria-label={`${shopName}, switch shop`}
        className={cn("flex h-11 max-w-full items-center gap-1.5 font-semibold", className)}
      >
        <span className="truncate">{shopName}</span>
        <ChevronDown aria-hidden className="size-5 shrink-0" />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="start"
          sideOffset={4}
          collisionPadding={16}
          className="z-60 max-h-(--radix-dropdown-menu-content-available-height) w-80 max-w-[calc(100vw-2rem)] overflow-y-auto rounded-button border border-input bg-background p-1.5 text-foreground"
        >
          <DropdownMenu.RadioGroup
            value={shopId}
            onValueChange={(id) => {
              if (id === shopId) return;
              onSwitch?.();
              switchShop(id);
            }}
          >
            {shops.map(({ id, shop_name, role }) => (
              <DropdownMenu.RadioItem
                key={id}
                value={id}
                className="flex min-h-14 cursor-pointer items-center gap-3 rounded-field px-3 py-1.5 outline-offset-0 data-highlighted:bg-muted"
              >
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold wrap-anywhere">{shop_name}</span>{" "}
                  <span className="block text-sm text-muted-foreground">
                    {role === "owner" ? "Your shop" : "Cashier"}
                  </span>
                </span>
                <DropdownMenu.ItemIndicator>
                  <Check aria-hidden strokeWidth={2.5} className="size-5" />
                </DropdownMenu.ItemIndicator>
              </DropdownMenu.RadioItem>
            ))}
          </DropdownMenu.RadioGroup>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
