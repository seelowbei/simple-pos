import { Navigate, Outlet } from "react-router";
import { meProblem, useMe } from "../../lib/shop.ts";
import { Loading, SkeletonList } from "../Loading.tsx";
import { StateMessage } from "../StateMessage.tsx";
import { Button } from "../ui/Button.tsx";
import { PhoneMenuHeader } from "./PhoneMenuHeader.tsx";

/** Waits for the role, so a cashier's browser never asks for an owner page's data. */
export default function OwnerPages() {
  const { data: me, error, isFetching, refetch } = useMe();
  const problem = meProblem(error);
  if (me) return me.shop?.role === "owner" ? <Outlet /> : <Navigate to="/pos" replace />;
  return (
    <>
      <PhoneMenuHeader />
      <main className="flex flex-1 flex-col overflow-y-auto p-4 wide:p-6">
        {problem ? (
          <StateMessage
            heading="h1"
            tone="problem"
            title="Your shop didn’t load"
            detail={problem}
            action={
              <Button size="large" busy={isFetching} onClick={() => void refetch()}>
                Try again
              </Button>
            }
          />
        ) : (
          <Loading>
            <SkeletonList />
          </Loading>
        )}
      </main>
    </>
  );
}
