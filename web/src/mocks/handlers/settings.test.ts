import { expect, test } from "vitest";
import { api } from "../../lib/api.ts";

const save = (display_name: string) =>
  api.PUT("/api/settings/paynow", {
    body: { type: "uen", value: "00000000X", display_name, is_own_number: true },
  });

test.each(["", "  ", "A".repeat(26), "Café Kopi", "KOPI 🍜"])(
  "the PayNow mock refuses the display name %j, like the API",
  async (name) => {
    const { error, response } = await save(name);
    expect(response.status).toBe(422);
    expect(error?.error.code).toBe("VALIDATION");
  },
);

test("the PayNow mock saves an allowed display name, trimmed", async () => {
  const { data } = await save(` ${"A".repeat(25)} `);
  expect(data?.paynow?.display_name).toBe("A".repeat(25));
});
