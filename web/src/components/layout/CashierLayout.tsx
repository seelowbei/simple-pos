import { Navigate, Outlet } from "react-router";
import { homePath, useMe } from "../../lib/shop.ts";
import { useTabShop } from "../../lib/tab-shop.ts";
import { Loading, SkeletonList } from "../Loading.tsx";
import { Notice } from "../ui/Notice.tsx";
import { AppBanner } from "./AppBanner.tsx";
import { PhoneMenuHeader } from "./PhoneMenuHeader.tsx";
import { TopMenu } from "./TopMenu.tsx";
import { useMenu } from "./use-menu.ts";
import { useSession } from "./use-session.ts";
import { useShopSwitch } from "./use-shop-switch.ts";

export default function CashierLayout() {
  useSession();
  const { data: me } = useMe();
  const upToDate = useTabShop();
  const { opening, failed } = useShopSwitch();
  const { isDemo, ...menu } = useMenu();

  if (upToDate && me && !me.shop) return <Navigate to={homePath(me)} replace />;
  return (
    <div className="flex min-h-dvh flex-col wide:h-dvh">
      <AppBanner isDemo={isDemo} />
      <TopMenu {...menu} />
      {failed && (
        <Notice tone="problem" className="rounded-none px-4 wide:px-6">
          <strong className="font-semibold">You’re still in {menu.shopName}.</strong> The other shop
          didn’t open. Try again.
        </Notice>
      )}
      {opening || !upToDate ? <OpeningShop /> : <Outlet />}
    </div>
  );
}

function OpeningShop() {
  return (
    <>
      <PhoneMenuHeader />
      <main className="flex-1 p-4 wide:p-6">
        <Loading label="Opening the shop">
          <SkeletonList />
        </Loading>
      </main>
    </>
  );
}
