import { PhoneMenuHeader } from "../../components/layout/PhoneMenuHeader.tsx";
import { Loading, Skeleton } from "../../components/Loading.tsx";
import { StateMessage } from "../../components/StateMessage.tsx";
import { Button } from "../../components/ui/Button.tsx";
import { Notice } from "../../components/ui/Notice.tsx";
import { ApiError } from "../../lib/api.ts";
import { useShop } from "../../lib/shop.ts";
import { usePaymentSettings } from "./payment-settings-queries.ts";
import { PayNowSections } from "./PayNowSections.tsx";
import { SettingsTabs } from "./SettingsTabs.tsx";
import { StripeSection } from "./StripeSection.tsx";

export default function PaymentSettingsPage() {
  return (
    <>
      <PhoneMenuHeader title="Settings" />
      <main className="flex flex-1 flex-col p-4 wide:min-h-0 wide:overflow-y-auto wide:p-6">
        <h1 className="mb-4 hidden text-3xl font-semibold wide:block">Settings</h1>
        <SettingsTabs />
        <div className="flex flex-1 flex-col pt-5 wide:max-w-170">
          <PaymentSettings />
        </div>
      </main>
    </>
  );
}

function PaymentSettings() {
  const settings = usePaymentSettings();
  // The page waits for the shop, because only the shop says whether it is the read-only demo.
  const shop = useShop();

  if (settings.data && shop.data) {
    const readOnly = shop.data.is_demo;
    return (
      <>
        {readOnly && (
          <Notice tone="warning" className="mb-5">
            <strong>These settings can’t be changed.</strong> Everyone who tries the demo shares
            this shop.
          </Notice>
        )}
        <div className="divide-y">
          <StripeSection settings={settings.data} readOnly={readOnly} />
          <PayNowSections saved={settings.data.paynow} readOnly={readOnly} />
        </div>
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
        title="Payment settings didn’t load"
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
        <div className="space-y-5 pb-5">
          <div className="flex items-center justify-between">
            <Skeleton className="h-6 w-36" />
            <Skeleton className="h-6.5 w-20" />
          </div>
          <Skeleton className="h-3.5 w-full" />
          <Skeleton className="h-3.5 w-3/5" />
          <Skeleton className="h-14" />
        </div>
        <div className="space-y-5 py-5">
          <Skeleton className="h-6 w-48" />
          {[0, 1, 2].map((field) => (
            <div key={field} className="space-y-2">
              <Skeleton className="h-3.5 w-28" />
              <Skeleton className="h-12" />
            </div>
          ))}
        </div>
      </div>
    </Loading>
  );
}
