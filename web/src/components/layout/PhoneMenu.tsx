import { Menu, X } from "lucide-react";
import { Dialog } from "radix-ui";
import { useEffect, useState, type ReactNode } from "react";
import { NavLink } from "react-router";
import { cn } from "../../lib/cn.ts";
import { Button } from "../ui/Button.tsx";
import { BottomBar } from "./BottomBar.tsx";
import { ShopSwitcher } from "./ShopSwitcher.tsx";
import { SignOutFailed } from "./SignOutFailed.tsx";
import type { MenuProps } from "./use-menu.ts";

type PhoneMenuProps = MenuProps & { banner?: ReactNode };

export function PhoneMenu({
  shopName,
  shopId,
  shops,
  navItems,
  banner,
  onSignOut,
  signingOut,
  signOutFailed,
}: PhoneMenuProps) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const wide = window.matchMedia("(min-width: 900px)");
    const closeWhenWide = () => {
      if (wide.matches) setOpen(false);
    };
    wide.addEventListener("change", closeWhenWide);
    return () => wide.removeEventListener("change", closeWhenWide);
  }, []);

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger
        aria-label="Menu"
        className="-mr-2.5 flex size-11 shrink-0 items-center justify-center"
      >
        <Menu aria-hidden />
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed inset-0 z-50 flex flex-col bg-background"
        >
          {banner}
          <div className="flex h-14.25 shrink-0 items-center border-b border-nav-border bg-nav px-4 text-nav-foreground">
            {shops.length > 1 ? (
              <div className="min-w-0 flex-1 text-xl">
                <Dialog.Title className="sr-only">{shopName}</Dialog.Title>
                <ShopSwitcher
                  shopName={shopName}
                  shopId={shopId}
                  shops={shops}
                  onSwitch={() => setOpen(false)}
                />
              </div>
            ) : (
              <Dialog.Title className="min-w-0 flex-1 truncate text-xl font-semibold">
                {shopName}
              </Dialog.Title>
            )}
            <Dialog.Close
              aria-label="Close menu"
              className="-mr-2.5 flex size-11 shrink-0 items-center justify-center"
            >
              <X aria-hidden />
            </Dialog.Close>
          </div>
          <nav aria-label="Main" className="flex-1 space-y-1 overflow-y-auto p-4">
            {navItems.map(({ to, label }) => (
              <NavLink
                key={to}
                to={to}
                onClick={() => setOpen(false)}
                className={({ isActive }) =>
                  cn(
                    "flex min-h-15 items-center rounded-button px-4 text-[22px] font-semibold",
                    isActive && "bg-primary text-primary-foreground",
                  )
                }
              >
                {label}
              </NavLink>
            ))}
          </nav>
          <BottomBar>
            {signOutFailed && <SignOutFailed className="mb-3" />}
            <Button variant="outline" className="w-full" busy={signingOut} onClick={onSignOut}>
              Sign out
            </Button>
          </BottomBar>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
