import { NavLink } from "react-router";
import { cn } from "../../lib/cn.ts";
import { Button } from "../ui/Button.tsx";
import { navItems } from "./nav-items.ts";
import { SignOutFailed } from "./SignOutFailed.tsx";

type TopMenuProps = {
  shopName: string;
  onSignOut: () => void;
  signingOut?: boolean;
  signOutFailed?: boolean;
};

export function TopMenu({ shopName, onSignOut, signingOut, signOutFailed }: TopMenuProps) {
  return (
    <>
      <header className="hidden h-16 items-center gap-6 border-b border-nav-border bg-nav px-6 text-nav-foreground wide:flex">
        <p className="min-w-0 flex-1 truncate text-[22px] font-semibold">{shopName}</p>
        <nav aria-label="Main" className="flex gap-1 text-[15px]">
          {navItems.map(({ to, label }) => (
            <NavLink
              key={to}
              to={to}
              className={({ isActive }) =>
                cn(
                  "flex h-11 items-center rounded-field px-3.5 font-semibold text-nav-muted",
                  isActive && "bg-nav-current text-nav-current-foreground",
                )
              }
            >
              {label}
            </NavLink>
          ))}
          <Button
            variant="ghost"
            size="small"
            busy={signingOut}
            onClick={onSignOut}
            className="px-3.5 font-normal text-nav-muted"
          >
            Sign out
          </Button>
        </nav>
      </header>
      {signOutFailed && <SignOutFailed className="hidden rounded-none px-6 wide:flex" />}
    </>
  );
}
