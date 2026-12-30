import { Outlet } from "react-router";
import { TopMenu } from "./TopMenu.tsx";
import { useMenu } from "./use-menu.ts";

/** Wraps every page that needs a session. Each page adds its own header for narrow screens. */
export default function CashierLayout() {
  return (
    <div className="flex min-h-dvh flex-col wide:h-dvh">
      <TopMenu {...useMenu()} />
      <Outlet />
    </div>
  );
}
