import { queryOptions, useQuery, type QueryClient } from "@tanstack/react-query";
import { api, ApiError, request, type Schemas } from "./api.ts";

export type Me = Schemas["MeOut"];

export const meQuery = queryOptions({
  queryKey: ["me"],
  queryFn: ({ signal }) => request(api.GET("/api/me", { signal })),
  // By default a request waits silently while offline, so no error would show.
  networkMode: "always",
  refetchOnReconnect: true,
});

export const useMe = () => useQuery(meQuery);

/** Why `/me` failed, or null when the login page is about to open instead. */
export function meProblem(error: Error | null) {
  const code = error instanceof ApiError ? error.code : null;
  if (!error || code === "NOT_SIGNED_IN") return null;
  return code === "NETWORK"
    ? "We couldn’t reach the server. Check your connection."
    : "Something went wrong on our side.";
}

export function useShop() {
  return useQuery({ ...meQuery, select: ({ shop }) => shop });
}

/** Saves an answer that is newer than any `/me` still on its way. */
export async function saveMe(queryClient: QueryClient, me: Me) {
  await queryClient.cancelQueries({ queryKey: meQuery.queryKey });
  queryClient.setQueryData(meQuery.queryKey, me);
}

export const rereadMe = (queryClient: QueryClient) =>
  queryClient.invalidateQueries({ queryKey: meQuery.queryKey });

export const ownsShop = (me: Me) => me.shops.some(({ role }) => role === "owner");

const LATER_KEY = "simple-pos.invitations-later";

/** "Not now" covers every tab until the next sign-in. */
export const answerInvitationsLater = () => localStorage.setItem(LATER_KEY, "yes");
export const askAboutInvitations = () => localStorage.removeItem(LATER_KEY);

export function homePath(me: Me) {
  const later = me.shops.length > 0 && localStorage.getItem(LATER_KEY) !== null;
  if (me.invitations.length > 0 && !later) return "/invitations";
  return me.shop ? "/pos" : "/start";
}
