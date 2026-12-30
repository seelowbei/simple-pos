import { useRef, useState, type FormEvent } from "react";
import { flushSync } from "react-dom";
import { ItemImage } from "../../components/ItemImage.tsx";
import { BottomBar } from "../../components/layout/BottomBar.tsx";
import { Button } from "../../components/ui/Button.tsx";
import { ConfirmDialog } from "../../components/ui/ConfirmDialog.tsx";
import { Input } from "../../components/ui/controls.tsx";
import { Field } from "../../components/ui/Field.tsx";
import { Notice } from "../../components/ui/Notice.tsx";
import { useShop } from "../../lib/shop.ts";
import { EditorPanel } from "./EditorPanel.tsx";
import {
  adviceFor,
  draftOf,
  photoAdviceFor,
  readDraft,
  type ItemDraft,
  type ItemErrors,
} from "./item-form.ts";
import {
  PhotoNotSavedError,
  useSaveItem,
  useSetItemActive,
  type Item,
  type ItemFields,
} from "./items-api.ts";
import { PhotoField } from "./PhotoField.tsx";

type ItemEditorProps = {
  item: Item | null;
  onClose: () => void;
  onSaved: (item: Item) => void;
};

export function ItemEditor({ item, onClose, onSaved }: ItemEditorProps) {
  const { data: shop, isPending: shopPending } = useShop();
  // Kept here, so a retry after a failed photo upload does not add the item twice.
  const [saved, setSaved] = useState(item);
  const [draft, setDraft] = useState(() => draftOf(item));
  const [photo, setPhoto] = useState<Blob | null>();
  const [errors, setErrors] = useState<ItemErrors>({});
  const [freeFields, setFreeFields] = useState<ItemFields | null>(null);
  const form = useRef<HTMLFormElement>(null);
  const price = useRef<HTMLInputElement>(null);
  const top = useRef<HTMLDivElement>(null);
  const save = useSaveItem();
  const setActive = useSetItemActive();
  const busy = save.isPending || setActive.isPending;

  const inputFor = (field: keyof ItemDraft) => ({
    autoComplete: "off",
    value: draft[field],
    onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
      const { value } = event.target;
      setDraft((current) => ({ ...current, [field]: value }));
      setErrors((current) => ({ ...current, [field]: undefined }));
    },
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    save.reset();
    setActive.reset();
    const { fields, errors: found = {} } = readDraft(draft);
    flushSync(() => setErrors(found));
    if (!fields) {
      form.current?.querySelector<HTMLElement>("[aria-invalid]")?.focus();
      top.current?.scrollIntoView?.({ block: "nearest" });
      return;
    }
    if (fields.price_cents === 0 && saved?.price_cents !== 0) setFreeFields(fields);
    else saveFields(fields);
  };

  const saveFields = (fields: ItemFields) => {
    save.mutate(
      { item: saved, fields, photo },
      {
        onSuccess: onSaved,
        onError: (error) => {
          if (error instanceof PhotoNotSavedError) setSaved(error.item);
          top.current?.scrollIntoView?.({ block: "nearest" });
        },
      },
    );
  };

  const toggleActive = () => {
    if (!saved || busy) return;
    save.reset();
    setActive.mutate(
      { id: saved.id, active: !saved.active },
      {
        onSuccess: ({ active }) => setSaved({ ...saved, active }),
        onError: () => top.current?.scrollIntoView?.({ block: "nearest" }),
      },
    );
  };

  const activeButton = (className: string) =>
    saved && (
      <Button
        variant="outline"
        busy={setActive.isPending}
        className={className}
        onClick={toggleActive}
      >
        {saved.active ? "Hide from the sale page" : "Show on the sale page"}
      </Button>
    );

  const problem = describeProblem(errors, save.error, setActive.error, saved, shop?.is_demo);
  const canChangePhoto = !shopPending && !shop?.is_demo;

  return (
    <EditorPanel title={saved ? "Edit item" : "Add item"} onClose={onClose}>
      <form ref={form} noValidate onSubmit={submit} className="flex flex-1 flex-col">
        <div ref={top} className="flex flex-1 scroll-mt-20 flex-col gap-4 p-4 wide:p-0 wide:pb-6">
          {problem && (
            <Notice tone="problem">
              <strong>{problem.title}</strong> {problem.advice}
            </Notice>
          )}
          {canChangePhoto ? (
            <PhotoField
              itemName={draft.name}
              savedUrl={saved?.image_url ?? null}
              photo={photo}
              onChange={setPhoto}
            />
          ) : (
            saved && (
              <ItemImage
                name={draft.name}
                src={saved.image_url}
                className="size-28 rounded-tile wide:size-32"
              />
            )
          )}
          <Field label="Name" error={errors.name}>
            {(control) => <Input {...control} {...inputFor("name")} />}
          </Field>
          <Field label="SKU (optional)" error={errors.sku}>
            {(control) => <Input {...control} {...inputFor("sku")} />}
          </Field>
          <Field
            label={shop?.gst_registered ? "Price, including GST" : "Price"}
            error={errors.price}
          >
            {(control) => (
              <Input {...control} {...inputFor("price")} ref={price} inputMode="decimal" />
            )}
          </Field>
          {activeButton("wide:hidden")}
        </div>
        <BottomBar className="flex flex-col gap-2.5 wide:static wide:border-0 wide:bg-transparent wide:p-0">
          <Button type="submit" size="large" busy={save.isPending}>
            {save.isPending ? "Saving…" : "Save item"}
          </Button>
          {activeButton("hidden wide:flex")}
        </BottomBar>
      </form>
      {freeFields && (
        <ConfirmDialog
          title="Save this item at $0.00?"
          detail="Customers won’t be charged for it."
          confirmText="Save at $0.00"
          cancelText="Change price"
          onConfirm={() => {
            setFreeFields(null);
            saveFields(freeFields);
          }}
          onCancel={() => setFreeFields(null)}
          onClosed={() => price.current?.focus()}
        />
      )}
    </EditorPanel>
  );
}

function describeProblem(
  errors: ItemErrors,
  saveError: Error | null,
  activeError: Error | null,
  saved: Item | null,
  isDemo = false,
) {
  const count = Object.values(errors).filter(Boolean).length;
  if (count > 0) {
    const advice = count === 1 ? "Fix the field below." : `Fix the ${count} fields below.`;
    return { title: "Not saved.", advice };
  }
  if (saveError instanceof PhotoNotSavedError) {
    return {
      title: "The item is saved, but its photo isn’t.",
      advice: photoAdviceFor(saveError.cause),
    };
  }
  if (saveError) return { title: "Not saved.", advice: adviceFor(saveError, isDemo) };
  if (activeError) {
    const title = saved?.active ? "Not hidden." : "Still hidden.";
    return { title, advice: adviceFor(activeError, isDemo) };
  }
  return null;
}
