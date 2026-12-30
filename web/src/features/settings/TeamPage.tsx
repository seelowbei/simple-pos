import { PhoneMenuHeader } from "../../components/layout/PhoneMenuHeader.tsx";
import { Loading, Skeleton, SkeletonList } from "../../components/Loading.tsx";
import { StateMessage } from "../../components/StateMessage.tsx";
import { Button } from "../../components/ui/Button.tsx";
import { ApiError } from "../../lib/api.ts";
import { useShop } from "../../lib/shop.ts";
import { SettingsTabs } from "./SettingsTabs.tsx";
import { TeamSections } from "./TeamSections.tsx";
import { useTeam } from "./team-queries.ts";

export default function TeamPage() {
  return (
    <>
      <PhoneMenuHeader title="Settings" />
      <main className="flex flex-1 flex-col p-4 wide:min-h-0 wide:overflow-y-auto wide:p-6">
        <h1 className="mb-4 hidden text-3xl font-semibold wide:block">Settings</h1>
        <SettingsTabs />
        <div className="flex flex-1 flex-col pt-5 wide:max-w-170">
          <Team />
        </div>
      </main>
    </>
  );
}

function Team() {
  const team = useTeam();
  const { data: shop } = useShop();

  if (team.data && shop) {
    return <TeamSections team={team.data} readAt={team.dataUpdatedAt} locked={shop.is_demo} />;
  }

  if (team.isError) {
    const offline = team.error instanceof ApiError && team.error.code === "NETWORK";
    return (
      <StateMessage
        tone="problem"
        title="Your team didn’t load"
        detail={
          offline
            ? "We couldn’t reach the server. Check your connection."
            : "Something went wrong on our side."
        }
        action={
          <Button size="large" busy={team.isFetching} onClick={() => void team.refetch()}>
            Try again
          </Button>
        }
      />
    );
  }

  return (
    <Loading>
      <div className="space-y-5">
        <Skeleton className="h-6 w-36" />
        <Skeleton className="h-12" />
        <SkeletonList rows={3} />
      </div>
    </Loading>
  );
}
