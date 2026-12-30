import type { ChangeEvent } from "react";
import { Input, Select } from "../../components/ui/controls.tsx";
import { Field } from "../../components/ui/Field.tsx";
import type { PromoDraft, PromoErrors } from "./promo-form.ts";

type NewPromoFieldsProps = {
  draft: PromoDraft;
  errors: PromoErrors;
  inputFor: (field: keyof PromoDraft) => {
    name: string;
    value: string;
    onChange: (event: ChangeEvent<HTMLInputElement | HTMLSelectElement>) => void;
  };
};

export function NewPromoFields({ draft, errors, inputFor }: NewPromoFieldsProps) {
  const percent = draft.type === "percent";
  return (
    <>
      <Field label="Code (optional)" hint="Leave empty and we’ll make one up." error={errors.code}>
        {(control) => (
          <Input
            {...control}
            {...inputFor("code")}
            autoCapitalize="characters"
            spellCheck={false}
            placeholder="For example, KOPI10"
            className="uppercase placeholder:normal-case"
          />
        )}
      </Field>
      <div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Type">
            {(control) => (
              <Select {...control} {...inputFor("type")}>
                <option value="percent">Percentage</option>
                <option value="fixed">Amount</option>
              </Select>
            )}
          </Field>
          <Field label={percent ? "Percent off" : "Amount off"} error={errors.value}>
            {(control) => (
              <Input
                {...control}
                {...inputFor("value")}
                inputMode={percent ? "numeric" : "decimal"}
              />
            )}
          </Field>
        </div>
        <p className="mt-1.5 text-sm text-muted-foreground">
          The code, type and value can’t be changed later.
        </p>
      </div>
    </>
  );
}
