import type { Schemas } from "../../lib/api.ts";
import { http } from "../http.ts";
import { shop, signedInTo } from "./shop.ts";

const daysFromNow = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();

const invitation: Schemas["InvitationOut"] = {
  id: "invitation-1",
  email: "priya@example.com",
  sent_at: daysFromNow(-1),
  expires_at: daysFromNow(6),
};

const team: Schemas["TeamOut"] = {
  members: [
    {
      user_id: "user-1",
      email: "owner@example.com",
      role: "owner",
      joined_at: "2026-01-05T02:00:00Z",
    },
    {
      user_id: "user-2",
      email: "aisha@example.com",
      role: "cashier",
      joined_at: "2026-02-02T02:00:00Z",
    },
  ],
  invitations: [
    invitation,
    {
      id: "invitation-2",
      email: "wei.ming@example.com",
      sent_at: daysFromNow(-9),
      expires_at: daysFromNow(-2),
    },
  ],
};

export const teamHandlers = [
  http.get("/api/team", ({ response }) => response(200).json(team)),
  http.post("/api/team/invitations", async ({ request, response }) => {
    const { email } = await request.json();
    return response(201).json({
      id: "invitation-3",
      email: email.trim().toLowerCase(),
      sent_at: daysFromNow(0),
      expires_at: daysFromNow(7),
      email_sent: true,
    });
  }),
  http.post("/api/team/invitations/{invitation_id}/resend", ({ params, response }) => {
    const saved = team.invitations.find(({ id }) => id === params.invitation_id) ?? invitation;
    return response(200).json({
      ...saved,
      sent_at: daysFromNow(0),
      expires_at: daysFromNow(7),
      email_sent: true,
    });
  }),
  http.delete("/api/team/invitations/{invitation_id}", ({ response }) => response(204).empty()),
  http.delete("/api/team/members/{user_id}", ({ response }) => response(204).empty()),
  http.post("/api/me/invitations/{invitation_id}/accept", ({ response }) =>
    response(200).json(signedInTo(shop)),
  ),
  http.post("/api/me/invitations/{invitation_id}/decline", ({ response }) =>
    response(200).json(signedInTo(shop)),
  ),
  http.put("/api/me/shop", ({ response }) => response(200).json(signedInTo(shop))),
  http.post("/api/me/shops", ({ response }) => response(201).json(signedInTo(shop))),
  http.delete("/api/me/shops/{shop_id}", ({ response }) =>
    response(200).json({ ...signedInTo(shop), shop: null, shops: [] }),
  ),
];
