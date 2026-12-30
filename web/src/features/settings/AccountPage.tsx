import { PhoneMenuHeader } from "../../components/layout/PhoneMenuHeader.tsx";
import { Loading, Skeleton } from "../../components/Loading.tsx";
import { StateMessage } from "../../components/StateMessage.tsx";
import { Button } from "../../components/ui/Button.tsx";
import { Notice } from "../../components/ui/Notice.tsx";
import { ApiError } from "../../lib/api.ts";
import { useShop } from "../../lib/shop.ts";
import { DeleteAccount } from "./DeleteAccount.tsx";
import { SettingsTabs } from "./SettingsTabs.tsx";

export default function AccountPage() {
  return (
    <>
      <PhoneMenuHeader title="Settings" />
      <main className="flex flex-1 flex-col p-4 wide:min-h-0 wide:overflow-y-auto wide:p-6">
        <h1 className="mb-4 hidden text-3xl font-semibold wide:block">Settings</h1>
        <SettingsTabs />
        <div className="flex flex-1 flex-col pt-5 wide:max-w-170">
          <Account />
        </div>
      </main>
    </>
  );
}

function Account() {
  const shop = useShop();

  if (shop.data) {
    return shop.data.is_demo ? (
      <Notice tone="warning">
        <strong>This account can’t be changed.</strong> Everyone who tries the demo shares this
        shop.
      </Notice>
    ) : (
      <DeleteAccount />
    );
  }

  if (shop.isError) {
    const offline = shop.error instanceof ApiError && shop.error.code === "NETWORK";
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
          <Button size="large" onClick={() => void shop.refetch()}>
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
