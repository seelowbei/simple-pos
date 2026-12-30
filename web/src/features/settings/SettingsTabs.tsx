import { NavLink } from "react-router";
import { cn } from "../../lib/cn.ts";

const tabs = [
  { to: "/settings", label: "Shop" },
  { to: "/settings/payments", label: "Payments" },
];

/** Looks like `Tabs`, but each tab is a link, because each opens its own page. */
export function SettingsTabs() {
  return (
    <nav aria-label="Settings" className="flex rounded-button bg-muted p-1 wide:max-w-90">
      {tabs.map(({ to, label }) => (
        <NavLink
          key={to}
          to={to}
          end
          className={({ isActive }) =>
            cn(
              "flex min-h-11 flex-1 items-center justify-center rounded-field px-4 text-[17px] font-semibold",
              isActive && "bg-primary text-primary-foreground",
            )
          }
        >
          {label}
        </NavLink>
      ))}
    </nav>
  );
}
