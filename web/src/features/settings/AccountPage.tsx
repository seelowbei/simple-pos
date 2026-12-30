import { DeleteAccount } from "../../components/DeleteAccount.tsx";
import { PhoneMenuHeader } from "../../components/layout/PhoneMenuHeader.tsx";
import { Loading, Skeleton } from "../../components/Loading.tsx";
import { StateMessage } from "../../components/StateMessage.tsx";
import { Button } from "../../components/ui/Button.tsx";
import { Notice } from "../../components/ui/Notice.tsx";
import { ApiError } from "../../lib/api.ts";
import { cn } from "../../lib/cn.ts";
import { useMe, useShop } from "../../lib/shop.ts";
import { LeaveShop } from "./LeaveShop.tsx";
import { SettingsTabs } from "./SettingsTabs.tsx";
import { SignOutEverywhere } from "./SignOutEverywhere.tsx";

export default function AccountPage() {
  const isOwner = useShop().data?.role === "owner";
  const title = isOwner ? "Settings" : "Account";
  return (
    <>
      <PhoneMenuHeader title={title} />
      <main className="flex flex-1 flex-col p-4 wide:min-h-0 wide:overflow-y-auto wide:p-6">
        <h1 className="mb-4 hidden text-3xl font-semibold wide:block">{title}</h1>
        {isOwner && <SettingsTabs />}
        <div className={cn("flex flex-1 flex-col wide:max-w-170", isOwner && "pt-5")}>
          <Account />
        </div>
      </main>
    </>
  );
}

function Account() {
  const me = useMe();
  const shop = me.data?.shop;

  if (me.data && shop) {
    return shop.is_demo ? (
      <Notice tone="warning">
        <strong>This account can’t be changed.</strong> Everyone who tries the demo shares this
        shop.
      </Notice>
    ) : (
      <div className="space-y-8">
        <SignOutEverywhere />
        {shop.role === "cashier" && <LeaveShop shop={shop} />}
        <DeleteAccount me={me.data} />
      </div>
    );
  }

  if (me.isError) {
    const offline = me.error instanceof ApiError && me.error.code === "NETWORK";
    return (
      <StateMessage
        tone="problem"
        title="Your account didn’t load"
        detail={
          offline
            ? "We couldn’t reach the server. Check your connection."
            : "Something went wrong on our side."
        }
        action={
          <Button size="large" onClick={() => void me.refetch()}>
            Try again
          </Button>
        }
      />
    );
  }

  return (
    <Loading>
      <div className="space-y-4">
        <Skeleton className="h-6 w-36" />
        <Skeleton className="h-3.5 w-4/5" />
        <Skeleton className="h-14 w-44" />
      </div>
    </Loading>
  );
}
