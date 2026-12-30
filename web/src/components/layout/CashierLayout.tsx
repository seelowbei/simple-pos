import { Outlet } from "react-router";
import { AppBanner } from "./AppBanner.tsx";
import { TopMenu } from "./TopMenu.tsx";
import { useMenu } from "./use-menu.ts";
import { useSignedOut } from "./use-signed-out.ts";

/** Wraps every page that needs a session. Each page adds its own header for narrow screens. */
export default function CashierLayout() {
  useSignedOut();
  const { isDemo, ...menu } = useMenu();
  return (
    <div className="flex min-h-dvh flex-col wide:h-dvh">
      <AppBanner isDemo={isDemo} />
      <TopMenu {...menu} />
      <Outlet />
    </div>
  );
}
