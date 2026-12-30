import type { Schemas } from "../../lib/api.ts";
import { http, notFound } from "../http.ts";

export const shop: Schemas["ShopOut"] = {
  id: "shop-1",
  shop_name: "Tiong Lane Cafe",
  role: "owner",
  is_demo: false,
  gst_registered: true,
  max_discount_percent: 20,
};

export const demoShop: Schemas["ShopOut"] = {
  ...shop,
  id: "demo",
  shop_name: "Demo shop",
  is_demo: true,
};

type Me = Schemas["MeOut"];

export const otherShop: Schemas["ShopOut"] = {
  id: "shop-2",
  shop_name: "Teh House",
  role: "cashier",
  is_demo: false,
  gst_registered: false,
  max_discount_percent: 10,
};

const membership = ({ id, shop_name, role }: Schemas["ShopOut"]) => ({ id, shop_name, role });

export const signedInTo = (shop: Schemas["ShopOut"], more: Partial<Me> = {}): Me => ({
  email: shop.is_demo ? null : "owner@example.com",
  shop,
  shops: [membership(shop)],
  invitations: [],
  ...more,
});

const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();

export const invitations: Me["invitations"] = [
  { id: "received-1", shop_name: otherShop.shop_name, expires_at: inDays(6) },
  { id: "received-2", shop_name: "Kopi Corner", expires_at: inDays(2) },
];

const twoShops = [membership(shop), membership(otherShop)];
const noShop = { shop: null, shops: [], email: "aisha@example.com" };

/** Who is signed in. Set `mock-session` in `sessionStorage` to one of these by hand. */
export const sessions = {
  owner: signedInTo(shop),
  cashier: signedInTo(otherShop, { email: "aisha@example.com" }),
  "two-shops": signedInTo(shop, { shops: twoShops }),
  "two-shops-cashier": signedInTo(otherShop, { shops: twoShops }),
  invited: signedInTo(shop, { invitations }),
  "invited-new": signedInTo(shop, { ...noShop, invitations }),
  "no-shop": signedInTo(shop, noShop),
  "choose-shop": signedInTo(shop, { shop: null, shops: twoShops }),
  demo: signedInTo(demoShop),
  "demo-cashier": signedInTo({ ...demoShop, role: "cashier" }),
} satisfies Record<string, Me>;

const sessionKey = "mock-session";
const meKey = "mock-me";

function readMe(): Me {
  const changed = sessionStorage.getItem(meKey);
  if (changed) return JSON.parse(changed) as Me;
  const name = sessionStorage.getItem(sessionKey) ?? "";
  return name in sessions ? sessions[name as keyof typeof sessions] : sessions.owner;
}

/** Keeps the answer until "Sign out", so joining, leaving and switching work across pages. */
export function changeMe(changes: Partial<Me>): Me {
  const me = { ...readMe(), ...changes };
  sessionStorage.setItem(meKey, JSON.stringify(me));
  return me;
}

const signOut = () => {
  sessionStorage.removeItem(sessionKey);
  sessionStorage.removeItem(meKey);
};

export const shopHandlers = [
  http.get("/api/health", ({ response }) =>
    response(200).json({ status: "ok", environment: "local" }),
  ),
  http.get("/api/me", ({ response }) => {
    if (sessionStorage.getItem(sessionKey) === "signed-out") {
      return response(401).json({ error: { code: "NOT_SIGNED_IN", message: "Sign in first." } });
    }
    return response(200).json(readMe());
  }),
  http.delete("/api/me", ({ response }) => {
    signOut();
    return response(204).empty();
  }),
  http.post("/api/auth/demo", async ({ request, response }) => {
    const role = (await request.json())?.role ?? "owner";
    signOut();
    sessionStorage.setItem(sessionKey, role === "cashier" ? "demo-cashier" : "demo");
    return response(200).json(readMe());
  }),
  http.post("/api/auth/logout", ({ response }) => {
    signOut();
    return response(204).empty();
  }),
  http.post("/api/auth/logout-everywhere", ({ response }) => {
    signOut();
    return response(204).empty();
  }),
  http.post("/api/me/invitations/{invitation_id}/accept", ({ params, response }) => {
    const me = readMe();
    const invitation = me.invitations.find(({ id }) => id === params.invitation_id);
    if (!invitation) return response(404).json(notFound);
    const joined = {
      ...otherShop,
      id: `shop-of-${invitation.id}`,
      shop_name: invitation.shop_name,
    };
    return response(200).json(
      changeMe({
        shop: joined,
        shops: [...me.shops, membership(joined)],
        invitations: me.invitations.filter(({ id }) => id !== invitation.id),
      }),
    );
  }),
  http.post("/api/me/invitations/{invitation_id}/decline", ({ params, response }) => {
    const left = readMe().invitations.filter(({ id }) => id !== params.invitation_id);
    return response(200).json(changeMe({ invitations: left }));
  }),
  http.put("/api/me/shop", async ({ request, response }) => {
    const { shop_id } = await request.json();
    const member = readMe().shops.find(({ id }) => id === shop_id);
    if (!member) return response(404).json(notFound);
    const opened = member.role === "owner" ? shop : { ...otherShop, ...member };
    return response(200).json(changeMe({ shop: opened }));
  }),
  http.post("/api/me/shops", ({ response }) =>
    response(201).json(changeMe({ shop, shops: [membership(shop), ...readMe().shops] })),
  ),
  http.delete("/api/me/shops/{shop_id}", ({ params, response }) =>
    response(200).json(
      changeMe({ shop: null, shops: readMe().shops.filter(({ id }) => id !== params.shop_id) }),
    ),
  ),
];
