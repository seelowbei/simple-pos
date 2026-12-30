import { PhoneMenuHeader } from "../../components/layout/PhoneMenuHeader.tsx";
import { Loading, Skeleton } from "../../components/Loading.tsx";
import { StateMessage } from "../../components/StateMessage.tsx";
import { Button } from "../../components/ui/Button.tsx";
import { ApiError } from "../../lib/api.ts";
import { useShop } from "../../lib/shop.ts";
import { DeleteAccount } from "./DeleteAccount.tsx";
import { SettingsForm } from "./SettingsForm.tsx";
import { useSettings } from "./settings-queries.ts";
import { SettingsTabs } from "./SettingsTabs.tsx";

export default function SettingsPage() {
  return (
    <>
      <PhoneMenuHeader title="Settings" />
      <main className="flex flex-1 flex-col p-4 wide:min-h-0 wide:overflow-y-auto wide:p-6">
        <h1 className="mb-4 hidden text-3xl font-semibold wide:block">Settings</h1>
        <SettingsTabs />
        <div className="flex flex-1 flex-col pt-5 wide:max-w-170">
          <ShopSettings />
        </div>
      </main>
    </>
  );
}

function ShopSettings() {
  const settings = useSettings();
  const shop = useShop();

  if (settings.data && shop.data) {
    return (
      <>
        <SettingsForm settings={settings.data} readOnly={shop.data.is_demo} />
        {!shop.data.is_demo && <DeleteAccount />}
      </>
    );
  }

  const failed = [settings, shop].filter((query) => query.isError);
  if (failed.length > 0) {
    const offline = failed.some(
      ({ error }) => error instanceof ApiError && error.code === "NETWORK",
    );
    return (
      <StateMessage
        tone="problem"
        title="Settings didn’t load"
        detail={
          offline
            ? "We couldn’t reach the server. Check your connection."
            : "Something went wrong on our side."
        }
        action={
          <Button size="large" onClick={() => failed.forEach((query) => void query.refetch())}>
            Try again
          </Button>
        }
      />
    );
  }

  return (
    <Loading>
      <div className="divide-y">
        {[2, 3, 1].map((fields, section) => (
          <div key={section} className="space-y-5 py-5 first:pt-0">
            <Skeleton className="h-6 w-32" />
            {Array.from({ length: fields }, (_, field) => (
              <div key={field} className="space-y-2">
                <Skeleton className="h-3.5 w-28" />
                <Skeleton className="h-12" />
              </div>
            ))}
          </div>
        ))}
      </div>
    </Loading>
  );
}
