import {
  useRef,
  useState,
  type ChangeEvent,
  type ComponentProps,
  type FormEvent,
  type MouseEvent,
} from "react";
import { flushSync } from "react-dom";
import { BottomBar } from "../../components/layout/BottomBar.tsx";
import { Button } from "../../components/ui/Button.tsx";
import { ConfirmDialog } from "../../components/ui/ConfirmDialog.tsx";
import { Input } from "../../components/ui/controls.tsx";
import { Field } from "../../components/ui/Field.tsx";
import { Notice } from "../../components/ui/Notice.tsx";
import { EditorPanel } from "./EditorPanel.tsx";
import { NewPromoFields } from "./NewPromoFields.tsx";
import {
  adviceFor,
  draftOf,
  readNewPromo,
  readTerms,
  type PromoDraft,
  type PromoErrors,
} from "./promo-form.ts";
import { discountText, usesText } from "./promo-text.ts";
import { useCreatePromo, useDeactivatePromo, useUpdatePromo, type Promo } from "./promos-api.ts";
import { PromoStatus } from "./PromoStatus.tsx";

type PromoEditorProps = {
  promo: Promo | null;
  takenCodes: string[];
  onClose: () => void;
  onSaved: (message: string) => void;
};

export function PromoEditor({ promo, takenCodes, onClose, onSaved }: PromoEditorProps) {
  // `promo` follows the server. Changes are measured from what the form first showed.
  const [opened] = useState(promo);
  const [draft, setDraft] = useState(() => draftOf(promo));
  const [errors, setErrors] = useState<PromoErrors>({});
  const [confirming, setConfirming] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const top = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const create = useCreatePromo();
  const update = useUpdatePromo();
  const deactivate = useDeactivatePromo();
  const saving = create.isPending || update.isPending;
  const busy = saving || deactivate.isPending;
  const inactive = promo?.status === "inactive";

  const inputFor = (field: keyof PromoDraft) => ({
    name: field,
    autoComplete: "off",
    value: draft[field],
    onChange: (event: ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
      const { value } = event.target;
      setDraft((current) => ({ ...current, [field]: value }));
      setErrors((current) => ({
        ...current,
        [field]: undefined,
        ...(field === "type" && { value: undefined }),
      }));
    },
  });

  // Browsers report a half-typed date as an empty one, which would save the code without it.
  const dateErrors = () => {
    const found: PromoErrors = {};
    for (const field of ["firstDay", "lastDay"] as const) {
      const input = form.current?.elements.namedItem(field) as HTMLInputElement;
      if (!input.validity.valid) found[field] = "Enter a full date, or clear it.";
    }
    return found;
  };

  const showTop = () => top.current?.scrollIntoView?.({ block: "nearest" });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (busy || inactive) return;
    create.reset();
    update.reset();
    deactivate.reset();

    const terms = promo && readTerms(draft, promo.used_count);
    const added = promo ? null : readNewPromo(draft, takenCodes);
    const found = { ...terms?.errors, ...added?.errors, ...dateErrors() };
    flushSync(() => setErrors(found));
    if (Object.keys(found).length > 0) {
      form.current?.querySelector<HTMLElement>("[aria-invalid]")?.focus();
      showTop();
    } else if (opened && terms?.fields) {
      update.mutate(
        { promo: opened, terms: terms.fields },
        { onSuccess: ({ code }) => onSaved(`${code} saved.`), onError: showTop },
      );
    } else if (added?.fields) {
      create.mutate(added.fields, {
        onSuccess: ({ code }) => onSaved(`${code} created.`),
        onError: showTop,
      });
    }
  };

  const confirmFirst = (event: MouseEvent<HTMLButtonElement>) => {
    if (busy) return;
    opener.current = event.currentTarget;
    setConfirming(true);
  };

  const confirmDeactivate = () => {
    if (!promo) return;
    create.reset();
    update.reset();
    deactivate.mutate(promo.id, {
      onSuccess: ({ code }) => onSaved(`${code} deactivated.`),
      onError: () => {
        setConfirming(false);
        showTop();
      },
    });
  };

  const openButton = (className: string) =>
    promo &&
    !inactive && (
      <Button variant="outline" className={className} onClick={confirmFirst}>
        Deactivate code
      </Button>
    );

  const problem = describeProblem(errors, create.error, update.error, deactivate.error);

  return (
    <EditorPanel title={promo ? "Edit promo code" : "New promo code"} onClose={onClose}>
      <form ref={form} noValidate onSubmit={submit} className="flex flex-1 flex-col">
        <div ref={top} className="flex flex-1 scroll-mt-20 flex-col gap-4 p-4 wide:p-0 wide:pb-6">
          {problem && (
            <Notice tone="problem">
              <strong>{problem.title}</strong> {problem.advice}
            </Notice>
          )}
          {promo ? (
            <PromoSummary promo={promo} />
          ) : (
            <NewPromoFields draft={draft} errors={errors} inputFor={inputFor} />
          )}
          <fieldset disabled={inactive} className="flex min-w-0 flex-col gap-4">
            <div className="grid grid-cols-2 gap-3 wide:grid-cols-1 wide:gap-4">
              <Field label="First day (optional)" error={errors.firstDay}>
                {(control) => <DateInput {...control} {...inputFor("firstDay")} />}
              </Field>
              <Field label="Last day (optional)" error={errors.lastDay}>
                {(control) => <DateInput {...control} {...inputFor("lastDay")} />}
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Use limit" error={errors.maxUses}>
                {(control) => (
                  <Input
                    {...control}
                    {...inputFor("maxUses")}
                    inputMode="numeric"
                    placeholder="No limit"
                  />
                )}
              </Field>
              <Field label="Min. spend" error={errors.minSpend}>
                {(control) => (
                  <Input
                    {...control}
                    {...inputFor("minSpend")}
                    inputMode="decimal"
                    placeholder="$0.00"
                  />
                )}
              </Field>
            </div>
          </fieldset>
          {openButton("wide:hidden")}
        </div>
        {!inactive && (
          <BottomBar className="flex flex-col gap-2.5 wide:static wide:border-0 wide:bg-transparent wide:p-0">
            <Button type="submit" size="large" busy={saving}>
              {saving ? "Saving…" : promo ? "Save code" : "Create code"}
            </Button>
            {openButton("hidden wide:flex")}
          </BottomBar>
        )}
      </form>
      {promo && confirming && (
        <ConfirmDialog
          title={`Deactivate ${promo.code}?`}
          detail="Customers can’t use it on new sales. You can’t turn it back on."
          confirmText="Deactivate code"
          busyText="Deactivating…"
          cancelText="Keep code"
          busy={deactivate.isPending}
          onConfirm={confirmDeactivate}
          onCancel={() => setConfirming(false)}
          onClosed={() => opener.current?.focus()}
        />
      )}
    </EditorPanel>
  );
}

function DateInput(props: ComponentProps<"input">) {
  return <Input {...props} type="date" min="2000-01-01" max="9999-12-31" />;
}

function PromoSummary({ promo }: { promo: Promo }) {
  return (
    <div>
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
        <span className="min-w-0 text-xl font-semibold wrap-anywhere">{promo.code}</span>
        <PromoStatus status={promo.status} />
      </div>
      <p className="mt-1 tabular-nums">
        {discountText(promo)}, {usesText(promo)} used
      </p>
      <p className="mt-1 text-sm text-muted-foreground">
        {promo.status === "inactive"
          ? "This code is inactive and can’t be turned back on."
          : "The code, type and value can’t be changed."}
      </p>
    </div>
  );
}

function describeProblem(
  errors: PromoErrors,
  createError: Error | null,
  updateError: Error | null,
  deactivateError: Error | null,
) {
  const count = Object.values(errors).filter(Boolean).length;
  if (count > 0) {
    const advice = count === 1 ? "Fix the field below." : `Fix the ${count} fields below.`;
    return { title: "Not saved.", advice };
  }
  if (createError) {
    const invalid = "Check the details. The code may already be in use.";
    return { title: "Not saved.", advice: adviceFor(createError, invalid) };
  }
  if (updateError) return { title: "Not saved.", advice: adviceFor(updateError) };
  if (deactivateError) return { title: "Not deactivated.", advice: adviceFor(deactivateError) };
  return null;
}
