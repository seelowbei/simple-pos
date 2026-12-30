import { Check, TriangleAlert } from "lucide-react";
import { useId, useRef, useState, type FormEvent } from "react";
import { Button } from "../../components/ui/Button.tsx";
import { CheckboxField } from "../../components/ui/CheckboxField.tsx";
import { Input, Select } from "../../components/ui/controls.tsx";
import { Field } from "../../components/ui/Field.tsx";
import { Notice } from "../../components/ui/Notice.tsx";
import { SystemPayNowQr } from "../../components/QrCode.tsx";
import { ApiError, type Schemas } from "../../lib/api.ts";
import { useSavePayNow } from "./payment-settings-queries.ts";
import {
  toDetails,
  toValues,
  validate,
  type PayNowType,
  type PayNowValues,
} from "./paynow-form.ts";

const numberLabels: Record<PayNowType, string> = { uen: "UEN", mobile: "Mobile number" };

type PayNowSectionsProps = { saved: Schemas["PayNowDetailsOut"] | null; readOnly: boolean };

export function PayNowSections({ saved, readOnly }: PayNowSectionsProps) {
  const [edits, setEdits] = useState<PayNowValues | null>(null);
  const [showErrors, setShowErrors] = useState(false);
  const save = useSavePayNow();
  const form = useRef<HTMLFormElement>(null);
  const failure = useRef<HTMLDivElement>(null);
  const ownNumberErrorId = useId();

  const values = edits ?? toValues(saved);
  const errors = showErrors ? validate(values) : {};
  const errorCount = Object.keys(errors).length;

  const change = (changed: Partial<PayNowValues>) => setEdits({ ...values, ...changed });
  const changeType = (type: PayNowType) =>
    change({ type, number: saved?.type === type ? saved.value : "", isOwnNumber: false });

  function submit(event: FormEvent) {
    event.preventDefault();
    if (readOnly || save.isPending) return;
    if (Object.keys(validate(values)).length > 0) {
      save.reset();
      setShowErrors(true);
      setTimeout(() => form.current?.querySelector<HTMLElement>("[aria-invalid]")?.focus());
      return;
    }
    setShowErrors(false);
    save.mutate(toDetails(values), {
      onSuccess: () => setEdits((current) => (current === edits ? null : current)),
      onError: () => setTimeout(() => failure.current?.focus()),
    });
  }

  return (
    <>
      <section aria-labelledby="paynow-heading" className="py-5">
        <h2 id="paynow-heading" className="text-xl font-semibold">
          Your own PayNow QR
        </h2>
        <p className="mt-4">
          The backup when Stripe isn’t available. The cashier checks your bank app and confirms.
        </p>
        <form ref={form} noValidate onSubmit={submit} className="mt-4 space-y-4">
          {errorCount > 0 && (
            <Notice tone="problem">
              <strong>Not saved.</strong> Fix the{" "}
              {errorCount === 1 ? "field" : `${errorCount} fields`} below.
            </Notice>
          )}
          {save.isError && errorCount === 0 && (
            <div ref={failure} tabIndex={-1} className="outline-none">
              <Notice tone="problem">
                <strong>Not saved.</strong> {saveProblem(save.error)}
              </Notice>
            </div>
          )}
          <fieldset
            disabled={readOnly}
            className="min-w-0 space-y-4 [&_input]:scroll-my-44 [&_select]:scroll-my-44"
          >
            <Field label="Pay to">
              {(control) => (
                <Select
                  {...control}
                  value={values.type}
                  onChange={(event) => changeType(event.target.value as PayNowType)}
                >
                  <option value="uen">{numberLabels.uen}</option>
                  <option value="mobile">{numberLabels.mobile}</option>
                </Select>
              )}
            </Field>
            <Field label={numberLabels[values.type]} error={errors.number}>
              {(control) => (
                <Input
                  {...control}
                  autoComplete="off"
                  inputMode={values.type === "mobile" ? "tel" : "text"}
                  value={values.number}
                  onChange={(event) => change({ number: event.target.value })}
                />
              )}
            </Field>
            <Field label="Display name" hint="Up to 25 characters." error={errors.displayName}>
              {(control) => (
                <Input
                  {...control}
                  autoComplete="off"
                  value={values.displayName}
                  onChange={(event) => change({ displayName: event.target.value })}
                />
              )}
            </Field>
            {!readOnly && (
              <div>
                <CheckboxField
                  label="This is my own mobile number or UEN"
                  aria-describedby={errors.isOwnNumber && ownNumberErrorId}
                  aria-invalid={errors.isOwnNumber ? true : undefined}
                  checked={values.isOwnNumber}
                  onChange={(event) => change({ isOwnNumber: event.target.checked })}
                />
                <div id={ownNumberErrorId} aria-live="polite">
                  {errors.isOwnNumber && (
                    <p className="flex items-start gap-1.5 text-[15px] font-semibold text-problem-foreground">
                      <TriangleAlert aria-hidden className="mt-1 size-4 shrink-0" />
                      {errors.isOwnNumber}
                    </p>
                  )}
                </div>
              </div>
            )}
          </fieldset>
          {!readOnly && (
            <div className="flex flex-col gap-3 pt-2 wide:flex-row wide:items-center wide:gap-5">
              <Button type="submit" size="large" busy={save.isPending} className="wide:min-w-55">
                {save.isPending ? "Saving…" : "Save PayNow details"}
              </Button>
              <p role="status" className="flex items-center gap-1.5 text-[15px]">
                {save.isSuccess && !edits && (
                  <>
                    <Check aria-hidden className="size-4 shrink-0" />
                    PayNow details saved.
                  </>
                )}
              </p>
            </div>
          )}
        </form>
      </section>
      <section aria-labelledby="preview-heading" className="space-y-4 py-5">
        <h2 id="preview-heading" className="text-xl font-semibold">
          QR preview
        </h2>
        {saved && edits && (
          <p className="text-[15px] text-muted-foreground">
            This is the QR for your saved details. Save your changes to update it.
          </p>
        )}
        {saved ? (
          <SystemPayNowQr
            data={saved.preview_qr_data}
            label="Preview of the shop’s own PayNow QR"
          />
        ) : (
          <p className="text-muted-foreground">
            {readOnly
              ? "This shop has no PayNow details."
              : "Save your PayNow details to see the QR here."}
          </p>
        )}
      </section>
    </>
  );
}

function saveProblem(error: Error): string {
  switch (error instanceof ApiError ? error.code : "UNKNOWN") {
    case "NETWORK":
      return "We couldn’t reach the server. Check your connection and try again.";
    case "VALIDATION":
      return "Some details weren’t accepted. Check the fields and try again.";
    case "DEMO_LOCKED":
      return "The demo shop’s settings can’t be changed.";
    default:
      return "Something went wrong on our side. Try again.";
  }
}
