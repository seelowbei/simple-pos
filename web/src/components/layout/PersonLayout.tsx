import { Outlet } from "react-router";
import { meProblem, useMe } from "../../lib/shop.ts";
import { useTabShop } from "../../lib/tab-shop.ts";
import { Loading, Skeleton } from "../Loading.tsx";
import { StateMessage } from "../StateMessage.tsx";
import { Button } from "../ui/Button.tsx";
import { AppBanner } from "./AppBanner.tsx";
import { useSession } from "./use-session.ts";

/** For signed-in people who may have no shop. Its pages read the person with `useOutletContext`. */
export default function PersonLayout() {
  useSession();
  const { data: me, error, isFetching, refetch } = useMe();
  const problem = meProblem(error);
  const upToDate = useTabShop();

  return (
    <div className="flex min-h-dvh flex-col">
      <AppBanner isDemo={me?.shop?.is_demo} />
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center p-6">
        {me && upToDate ? (
          <Outlet context={me} />
        ) : problem && !me ? (
          <StateMessage
            heading="h1"
            tone="problem"
            title="Your account didn’t load"
            detail={problem}
            action={
              <Button size="large" busy={isFetching} onClick={() => void refetch()}>
                Try again
              </Button>
            }
          />
        ) : (
          <PersonLoading />
        )}
      </main>
    </div>
  );
}

export function PersonLoading() {
  return (
    <Loading>
      <div className="space-y-4">
        <Skeleton className="h-10 w-3/5" />
        <Skeleton className="h-4 w-4/5" />
        <Skeleton className="h-14" />
      </div>
    </Loading>
  );
}
