import { useRef } from "react";
import { Navigate, useNavigate, useOutletContext } from "react-router";
import { Button } from "../../components/ui/Button.tsx";
import { Notice } from "../../components/ui/Notice.tsx";
import { formatDate } from "../../lib/dates.ts";
import { answerInvitationsLater, homePath, type Me } from "../../lib/shop.ts";
import { PersonPage } from "./PersonPage.tsx";
import { adviceFor, isGone, useDecline, useJoin, type Invitation } from "./shops-api.ts";

export default function InvitationsPage() {
  const me = useOutletContext<Me>();
  const navigate = useNavigate();
  const join = useJoin();
  const decline = useDecline();
  const title = useRef<HTMLHeadingElement>(null);

  const busy = join.isPending || decline.isPending;
  const gone = isGone(join.error) ? join.variables : null;
  const error = join.error ?? decline.error;

  if (me.invitations.length === 0 && !gone) {
    return <Navigate to={homePath(me)} replace />;
  }
  return (
    <PersonPage
      title={me.invitations.length > 0 ? "You’re invited" : "No open invitations"}
      titleRef={title}
      email={me.email}
    >
      {gone && (
        <Notice tone="problem" className="wrap-anywhere">
          <strong className="font-semibold">You didn’t join {gone.shop_name}.</strong> The
          invitation has expired or was cancelled. Ask the shop owner to send it again.
        </Notice>
      )}
      {error && !isGone(error) && !busy && (
        <Notice tone="problem">
          <strong className="font-semibold">Your answer wasn’t saved.</strong> {adviceFor(error)}
        </Notice>
      )}
      <ul className="space-y-3 empty:hidden">
        {me.invitations.map((invitation) => (
          <InvitationCard
            key={invitation.id}
            invitation={invitation}
            joining={join.isPending && join.variables.id === invitation.id}
            declining={decline.isPending && decline.variables.id === invitation.id}
            busy={busy}
            onJoin={() => {
              decline.reset();
              join.mutate(invitation);
            }}
            onDecline={() => {
              join.reset();
              decline.mutate(invitation, { onSettled: () => title.current?.focus() });
            }}
          />
        ))}
      </ul>
      {me.invitations.length === 0 ? (
        <Button size="large" className="w-full" onClick={() => void navigate(homePath(me))}>
          Continue
        </Button>
      ) : (
        me.shops.length > 0 && (
          <Button
            variant="ghost"
            className="w-full"
            disabled={busy}
            onClick={() => {
              answerInvitationsLater();
              void navigate(homePath(me), { replace: true });
            }}
          >
            Not now
          </Button>
        )
      )}
    </PersonPage>
  );
}

type InvitationCardProps = {
  invitation: Invitation;
  joining: boolean;
  declining: boolean;
  busy: boolean;
  onJoin: () => void;
  onDecline: () => void;
};

function InvitationCard({
  invitation: { shop_name, expires_at },
  joining,
  declining,
  busy,
  onJoin,
  onDecline,
}: InvitationCardProps) {
  return (
    <li className="rounded-tile bg-muted p-5">
      <h2 className="text-xl leading-snug font-semibold wrap-anywhere">
        Join {shop_name} as a cashier?
      </h2>
      <p className="mt-1.5 text-muted-foreground">
        You’ll be able to sell and take payment. The shop owner will see your email address. The
        invitation ends on {formatDate(expires_at)}.
      </p>
      <div className="mt-4 grid grid-cols-2 gap-3">
        <Button aria-label={joining ? undefined : `Join ${shop_name}`} busy={busy} onClick={onJoin}>
          {joining ? "Joining…" : "Join"}
        </Button>
        <Button
          variant="outline"
          aria-label={declining ? undefined : `Decline ${shop_name}`}
          busy={busy}
          onClick={onDecline}
        >
          {declining ? "Declining…" : "Decline"}
        </Button>
      </div>
    </li>
  );
}
