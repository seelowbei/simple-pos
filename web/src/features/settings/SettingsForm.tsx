import { Check } from "lucide-react";
import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { BottomBar } from "../../components/layout/BottomBar.tsx";
import { Button } from "../../components/ui/Button.tsx";
import { CheckboxField } from "../../components/ui/CheckboxField.tsx";
import { Input } from "../../components/ui/controls.tsx";
import { Field } from "../../components/ui/Field.tsx";
import { Notice } from "../../components/ui/Notice.tsx";
import { ApiError, type Schemas } from "../../lib/api.ts";
import { toUpdate, toValues, validate, type SettingsValues } from "./settings-form.ts";
import { useSaveSettings } from "./settings-queries.ts";

type SettingsFormProps = { settings: Schemas["SettingsOut"]; readOnly: boolean };

export function SettingsForm({ settings, readOnly }: SettingsFormProps) {
  // Null until something is typed, so an untouched form follows the saved settings.
  const [edits, setEdits] = useState<SettingsValues | null>(null);
  const [showErrors, setShowErrors] = useState(false);
  const save = useSaveSettings();
  const form = useRef<HTMLFormElement>(null);
  const failure = useRef<HTMLDivElement>(null);

  const values = edits ?? toValues(settings);
  const errors = showErrors ? validate(values) : {};
  const errorCount = Object.keys(errors).length;

  const change = (changed: Partial<SettingsValues>) => setEdits({ ...values, ...changed });

  function submit(event: FormEvent) {
    event.preventDefault();
    if (readOnly || save.isPending) return;
    if (Object.keys(validate(values)).length > 0) {
      save.reset();
      setShowErrors(true);
      // The fields are marked invalid only after the next render.
      setTimeout(() => form.current?.querySelector<HTMLElement>("[aria-invalid]")?.focus());
      return;
    }
    setShowErrors(false);
    save.mutate(toUpdate(values), {
      // Keeps anything typed while saving.
      onSuccess: () => setEdits((current) => (current === edits ? null : current)),
      onError: () => setTimeout(() => failure.current?.focus()),
    });
  }

  return (
    <form ref={form} noValidate onSubmit={submit} className="flex flex-1 flex-col">
      {readOnly && (
        <Notice tone="warning" className="mb-5">
          <strong>These settings can’t be changed.</strong> Everyone who tries the demo shares this
          shop.
        </Notice>
      )}
      {errorCount > 0 && (
        <Notice tone="problem" className="mb-5">
          <strong>Not saved.</strong> Fix the {errorCount === 1 ? "field" : `${errorCount} fields`}{" "}
          below.
        </Notice>
      )}
      {save.isError && errorCount === 0 && (
        <div ref={failure} tabIndex={-1} className="mb-5 outline-none">
          <Notice tone="problem">
            <strong>Not saved.</strong> {saveProblem(save.error)}
          </Notice>
        </div>
      )}
      <fieldset
        disabled={readOnly}
        className="min-w-0 divide-y [&_input]:scroll-mt-44 [&_input]:scroll-mb-40"
      >
        <Section title="Shop details">
          <Field label="Shop name" hint="Shown on invoices." error={errors.shopName}>
            {(control) => (
              <Input
                {...control}
                value={values.shopName}
                onChange={(event) => change({ shopName: event.target.value })}
              />
            )}
          </Field>
          <Field
            label="Address"
            hint="Shown on invoices. Required for GST-registered shops."
            error={errors.shopAddress}
          >
            {(control) => (
              <Input
                {...control}
                value={values.shopAddress}
                onChange={(event) => change({ shopAddress: event.target.value })}
              />
            )}
          </Field>
        </Section>
        <Section title="GST">
          <CheckboxField
            label="This shop is GST-registered"
            hint="Your prices already include GST. Invoices will show the amount."
            checked={values.gstRegistered}
            onChange={(event) => change({ gstRegistered: event.target.checked })}
          />
          {values.gstRegistered && (
            <div className="grid gap-4 wide:grid-cols-2">
              <Field label="GST registration number" error={errors.gstRegNo}>
                {(control) => (
                  <Input
                    {...control}
                    value={values.gstRegNo}
                    onChange={(event) => change({ gstRegNo: event.target.value })}
                  />
                )}
              </Field>
              <Field label="GST rate, %" error={errors.gstRate}>
                {(control) => (
                  <Input
                    {...control}
                    inputMode="decimal"
                    value={values.gstRate}
                    onChange={(event) => change({ gstRate: event.target.value })}
                  />
                )}
              </Field>
            </div>
          )}
        </Section>
        <Section title="Discounts">
          <Field
            label="Maximum cart discount, %"
            hint="Cashiers can’t give more than this."
            error={errors.maxDiscount}
          >
            {(control) => (
              <Input
                {...control}
                inputMode="numeric"
                value={values.maxDiscount}
                onChange={(event) => change({ maxDiscount: event.target.value })}
              />
            )}
          </Field>
        </Section>
      </fieldset>
      {!readOnly && (
        <BottomBar className="-mx-4 mt-auto -mb-4 wide:static wide:m-0 wide:flex wide:flex-row-reverse wide:items-center wide:justify-between wide:gap-6 wide:px-0 wide:pt-6">
          <p
            role="status"
            className="mb-3 flex items-center gap-1.5 text-[15px] text-muted-foreground wide:mb-0"
          >
            {save.isSuccess && !edits ? (
              <>
                <Check aria-hidden className="size-4 shrink-0" />
                Settings saved. They apply to new orders only.
              </>
            ) : (
              "Changes apply to new orders only."
            )}
          </p>
          <Button
            type="submit"
            size="large"
            busy={save.isPending}
            className="w-full wide:w-auto wide:min-w-55"
          >
            {save.isPending ? "Saving…" : "Save settings"}
          </Button>
        </BottomBar>
      )}
    </form>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-4 py-5 first:pt-0">
      <h2 className="text-xl font-semibold">{title}</h2>
      {children}
    </section>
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
