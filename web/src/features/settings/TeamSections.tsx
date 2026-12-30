import { Check, TriangleAlert } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Button } from "../../components/ui/Button.tsx";
import { ConfirmDialog } from "../../components/ui/ConfirmDialog.tsx";
import { Input } from "../../components/ui/controls.tsx";
import { Field } from "../../components/ui/Field.tsx";
import { Notice } from "../../components/ui/Notice.tsx";
import { StatusBadge } from "../../components/ui/StatusBadge.tsx";
import type { Schemas } from "../../lib/api.ts";
import { formatDate } from "../../lib/dates.ts";
import {
  isRefusedAddress,
  teamProblem,
  useCancelInvitation,
  useInvite,
  useRemoveCashier,
  useResend,
  type Invitation,
  type TeamMember,
} from "./team-queries.ts";

type Asking = { remove: TeamMember } | { cancel: Invitation } | null;
type Message = { tone: "good" | "warning" | "problem"; title: string; detail?: string };

type TeamSectionsProps = { team: Schemas["TeamOut"]; readAt: number; locked: boolean };

export function TeamSections({ team, readAt, locked }: TeamSectionsProps) {
  const [message, setMessage] = useState<Message | null>(null);
  const [asking, setAsking] = useState<Asking>(null);
  const resend = useResend();
  const remove = useRemoveCashier();
  const cancel = useCancelInvitation();
  const opener = useRef<HTMLElement | null>(null);
  const title = useRef<HTMLHeadingElement>(null);

  const ask = (next: Asking) => {
    opener.current = document.activeElement as HTMLElement | null;
    setMessage(null);
    setAsking(next);
  };
  const finish = (next: Message) => {
    setAsking(null);
    setMessage(next);
  };
  const showSent = ({ email, email_sent }: Schemas["SentInvitationOut"]) =>
    setMessage(
      email_sent
        ? { tone: "good", title: `Invitation sent to ${email}.` }
        : {
            tone: "warning",
            title: `${email} is invited, but the email wasn’t sent.`,
            detail: `Ask them to open ${window.location.origin} and sign in with Google using that address.`,
          },
    );

  return (
    <div className="space-y-8">
      {locked && (
        <Notice tone="warning">
          <strong>This team can’t be changed.</strong> It’s a sample, because everyone who tries the
          demo shares this shop.
        </Notice>
      )}
      <div>
        <InviteForm locked={locked} onStart={() => setMessage(null)} onSent={showSent} />
        <TeamMessage message={message} />
      </div>

      <section>
        <h2 ref={title} tabIndex={-1} className="text-xl font-semibold outline-none">
          Members
        </h2>
        <ul className="mt-1">
          {team.members.map((member) => (
            <Row
              key={member.user_id}
              title={member.email}
              detail={`${member.role === "owner" ? "Owner" : "Cashier"}, joined ${formatDate(member.joined_at)}`}
            >
              {member.role === "cashier" && (
                <Button
                  variant="outline"
                  size="small"
                  aria-label={`Remove ${member.email}`}
                  disabled={locked}
                  onClick={() => ask({ remove: member })}
                >
                  Remove
                </Button>
              )}
            </Row>
          ))}
        </ul>
      </section>

      <section>
        <h2 className="text-xl font-semibold">Invitations</h2>
        {team.invitations.length === 0 ? (
          <p className="mt-2 text-muted-foreground">Nobody is waiting to join.</p>
        ) : (
          <ul className="mt-1">
            {team.invitations.map((invitation) => {
              const expired = Date.parse(invitation.expires_at) <= readAt;
              const sending = resend.isPending && resend.variables.id === invitation.id;
              return (
                <Row
                  key={invitation.id}
                  title={invitation.email}
                  badge={
                    expired && (
                      <StatusBadge tone="warning" icon={TriangleAlert}>
                        Expired
                      </StatusBadge>
                    )
                  }
                  detail={`Sent ${formatDate(invitation.sent_at)}, ${expired ? "expired" : "expires"} ${formatDate(invitation.expires_at)}`}
                >
                  <Button
                    variant="outline"
                    size="small"
                    aria-label={`Send again to ${invitation.email}`}
                    disabled={locked}
                    busy={resend.isPending}
                    onClick={() => {
                      setMessage(null);
                      resend.mutate(invitation, {
                        onSuccess: showSent,
                        onError: (error) =>
                          setMessage({
                            tone: "problem",
                            title: "The invitation wasn’t sent again.",
                            detail: teamProblem(error),
                          }),
                      });
                    }}
                  >
                    {sending ? "Sending…" : "Send again"}
                  </Button>
                  <Button
                    variant="outline"
                    size="small"
                    aria-label={`Cancel the invitation to ${invitation.email}`}
                    disabled={locked}
                    onClick={() => ask({ cancel: invitation })}
                  >
                    Cancel
                  </Button>
                </Row>
              );
            })}
          </ul>
        )}
      </section>

      {asking && (
        <ConfirmDialog
          {...("remove" in asking
            ? {
                title: `Remove ${asking.remove.email}?`,
                detail: "Their access ends at once. Past orders are kept.",
                confirmText: "Remove cashier",
                busyText: "Removing…",
                cancelText: "Keep cashier",
                busy: remove.isPending,
                onConfirm: () =>
                  remove.mutate(asking.remove, {
                    onSuccess: () =>
                      finish({ tone: "good", title: `${asking.remove.email} was removed.` }),
                    onError: (error) =>
                      finish({
                        tone: "problem",
                        title: `${asking.remove.email} wasn’t removed.`,
                        detail: teamProblem(error),
                      }),
                  }),
              }
            : {
                title: "Cancel this invitation?",
                detail: `${asking.cancel.email} can’t join with it any more. You can invite them again later.`,
                confirmText: "Cancel invitation",
                busyText: "Cancelling…",
                cancelText: "Keep invitation",
                busy: cancel.isPending,
                onConfirm: () =>
                  cancel.mutate(asking.cancel, {
                    onSuccess: () =>
                      finish({
                        tone: "good",
                        title: `The invitation to ${asking.cancel.email} was cancelled.`,
                      }),
                    onError: (error) =>
                      finish({
                        tone: "problem",
                        title: "The invitation wasn’t cancelled.",
                        detail: teamProblem(error),
                      }),
                  }),
              })}
          onCancel={() => setAsking(null)}
          onClosed={() => (opener.current?.isConnected ? opener.current : title.current)?.focus()}
        />
      )}
    </div>
  );
}

function TeamMessage({ message }: { message: Message | null }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // On a phone, the button that was pressed can be far below.
    if (message) box.current?.scrollIntoView?.({ block: "nearest" });
  }, [message]);
  return (
    <div ref={box} className="scroll-my-20">
      <div role="status">
        {message?.tone === "good" && (
          <p className="mt-4 flex items-center gap-2.5 rounded-button bg-good px-3.5 py-3 font-semibold text-good-foreground">
            <Check aria-hidden strokeWidth={2.5} className="size-4 shrink-0" />
            <span className="min-w-0 wrap-anywhere">{message.title}</span>
          </p>
        )}
      </div>
      {message && message.tone !== "good" && (
        <Notice tone={message.tone} alert className="mt-4 wrap-anywhere">
          <strong className="font-semibold">{message.title}</strong> {message.detail}
        </Notice>
      )}
    </div>
  );
}

type RowProps = { title: string; badge?: ReactNode; detail: string; children: ReactNode };

function Row({ title, badge, detail, children }: RowProps) {
  return (
    <li className="flex min-h-17 flex-wrap items-center gap-x-4 gap-y-2.5 border-b py-3">
      <div className="min-w-0 flex-1 basis-60">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="min-w-0 text-[17px] font-semibold wrap-anywhere">{title}</span>
          {badge}
        </p>
        <p className="text-[15px] text-muted-foreground">{detail}</p>
      </div>
      <div className="flex gap-2.5 empty:hidden">{children}</div>
    </li>
  );
}

const ADDRESS_HELP = "Enter an email address, such as name@example.com.";
const looksLikeEmail = (text: string) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(text);

type InviteFormProps = {
  locked: boolean;
  onStart: () => void;
  onSent: (invitation: Schemas["SentInvitationOut"]) => void;
};

function InviteForm({ locked, onStart, onSent }: InviteFormProps) {
  const [email, setEmail] = useState("");
  const [mistake, setMistake] = useState<string>();
  const input = useRef<HTMLInputElement>(null);
  const invite = useInvite();
  const refused = invite.error && isRefusedAddress(invite.error);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (locked || invite.isPending) return;
    onStart();
    const address = email.trim();
    if (!looksLikeEmail(address)) {
      setMistake(ADDRESS_HELP);
      input.current?.focus();
      return;
    }
    invite.mutate(address, {
      onSuccess: (invitation) => {
        setEmail("");
        onSent(invitation);
      },
      onError: (error) => {
        if (isRefusedAddress(error)) input.current?.focus();
      },
    });
  }

  return (
    <form noValidate onSubmit={submit} className="space-y-4">
      <div>
        <h2 className="text-xl font-semibold">Invite a cashier</h2>
        <p className="mt-1.5 text-muted-foreground">
          Cashiers can sell and take payment. They can’t see orders, reports or settings.
        </p>
      </div>
      {invite.error && !refused && (
        <Notice tone="problem">
          <strong className="font-semibold">Not invited.</strong> {teamProblem(invite.error)}
        </Notice>
      )}
      <Field
        label="Google email address"
        hint="They have 7 days to join, and must sign in with this address."
        error={mistake ?? (refused ? invite.error?.message : undefined)}
      >
        {(control) => (
          <Input
            {...control}
            ref={input}
            type="email"
            inputMode="email"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            maxLength={254}
            disabled={locked}
            readOnly={invite.isPending}
            value={email}
            onChange={(event) => {
              setEmail(event.target.value);
              setMistake(undefined);
              if (refused) invite.reset();
            }}
          />
        )}
      </Field>
      <Button type="submit" size="large" disabled={locked} busy={invite.isPending}>
        {invite.isPending ? "Inviting…" : "Invite cashier"}
      </Button>
    </form>
  );
}
