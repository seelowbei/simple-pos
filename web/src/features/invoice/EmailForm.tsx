import { useRef, useState, type FormEvent } from "react";
import { Button } from "../../components/ui/Button.tsx";
import { Input } from "../../components/ui/controls.tsx";
import { Field } from "../../components/ui/Field.tsx";
import { Notice } from "../../components/ui/Notice.tsx";
import { ApiError } from "../../lib/api.ts";
import { useSendInvoice } from "./use-invoice.ts";

const maxEmails = 3;
const emailPattern = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const notSent = "The email wasn’t sent.";
const emailProblem = "Enter an email address, such as you@example.com.";

type EmailFormProps = { token: string; emailsLeft: number };

export function EmailForm({ token, emailsLeft }: EmailFormProps) {
  const send = useSendInvoice(token);
  const input = useRef<HTMLInputElement>(null);
  const [email, setEmail] = useState("");
  const [sentTo, setSentTo] = useState("");
  const [invalid, setInvalid] = useState(false);

  function submit(event: FormEvent) {
    event.preventDefault();
    const address = email.trim();
    setSentTo("");
    send.reset();
    if (!emailPattern.test(address)) {
      setInvalid(true);
      input.current?.focus();
      return;
    }
    setInvalid(false);
    send.mutate(address, {
      onSuccess: () => {
        setSentTo(address);
        setEmail("");
      },
      onError: (error) => setInvalid(error instanceof ApiError && error.code === "VALIDATION"),
    });
  }

  const limitReached = emailsLeft <= 0 && !send.isPending;
  const problem = invalid ? notSent : send.error && sendProblem(send.error, limitReached);

  return (
    <form noValidate onSubmit={submit} aria-label="Email a copy">
      {problem && (
        <Notice tone="problem" className="mb-3">
          {problem}
        </Notice>
      )}
      {/* Always rendered: screen readers only announce changes inside an existing live region. */}
      <div role="status">
        {sentTo && (
          <p className="mb-3 font-semibold wrap-anywhere">
            Sent to {sentTo}. It can take a few minutes to arrive.
          </p>
        )}
        {limitReached && (
          <p className="text-muted-foreground">
            All {maxEmails} emails for this invoice have been used. You can still download the PDF.
          </p>
        )}
      </div>
      {!limitReached && (
        <>
          <Field
            label="Email a copy"
            error={invalid ? emailProblem : undefined}
            hint={`We don’t keep your address. ${emailsLeft} ${emailsLeft === 1 ? "email" : "emails"} left for this invoice.`}
          >
            {(control) => (
              <Input
                {...control}
                ref={input}
                type="email"
                autoComplete="email"
                maxLength={254}
                placeholder="you@example.com"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
            )}
          </Field>
          <Button type="submit" variant="outline" className="mt-3 w-full" busy={send.isPending}>
            {send.isPending ? "Sending…" : "Send email"}
          </Button>
        </>
      )}
    </form>
  );
}

function sendProblem(error: Error, limitReached: boolean): string {
  const code = error instanceof ApiError ? error.code : "UNKNOWN";
  if (code === "LIMIT_REACHED") return limitReached ? notSent : `${notSent} ${error.message}`;
  if (code === "NETWORK" || code === "UNKNOWN") {
    return "We can’t tell if the email was sent. Check your inbox before you send it again.";
  }
  if (code === "EMAIL_FAILED") {
    return limitReached
      ? notSent
      : `${notSent} Check the address, then try again. This try still counts.`;
  }
  return `${notSent} Try again later, or download the PDF.`;
}
