import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router";
import { api, ApiError, request, type Schemas } from "../../lib/api.ts";
import { rereadMe, saveMe, type Me } from "../../lib/shop.ts";

export type Invitation = Schemas["ReceivedInvitationOut"];

// "always" makes a request fail at once when offline, instead of waiting without a message.
const networkMode = "always";

const invitationPath = ({ id }: Invitation) => ({ params: { path: { invitation_id: id } } });

/** Each answer puts the session in a shop, so the sale page opens. */
function useEnterShop<T>(send: (wanted: T) => Promise<Me>) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  return useMutation({
    mutationFn: send,
    networkMode,
    onSuccess: async (me) => {
      await saveMe(queryClient, me);
      await navigate("/pos", { replace: true });
    },
    onError: () => void rereadMe(queryClient),
  });
}

export const useJoin = () =>
  useEnterShop((invitation: Invitation) =>
    request(api.POST("/api/me/invitations/{invitation_id}/accept", invitationPath(invitation))),
  );

export const useOpenShop = () =>
  useEnterShop((shop_id: string) => request(api.PUT("/api/me/shop", { body: { shop_id } })));

export const useCreateShop = () => useEnterShop<void>(() => request(api.POST("/api/me/shops")));

export function useDecline() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (invitation: Invitation) =>
      request(api.POST("/api/me/invitations/{invitation_id}/decline", invitationPath(invitation))),
    networkMode,
    onSuccess: (me) => saveMe(queryClient, me),
    onError: () => void rereadMe(queryClient),
  });
}

export const isGone = (error: Error | null) =>
  error instanceof ApiError && error.code === "NOT_FOUND";

export const adviceFor = (error: Error) =>
  error instanceof ApiError && error.code === "NETWORK"
    ? "We couldn’t reach the server. Check your connection and try again."
    : "Something went wrong on our side. Try again.";
