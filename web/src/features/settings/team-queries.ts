import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, ApiError, request, type Schemas } from "../../lib/api.ts";

export type TeamMember = Schemas["TeamMemberOut"];
export type Invitation = Schemas["InvitationOut"];

const teamKey = ["team"];

// "always" makes a request fail at once when offline, instead of waiting without a message.
const networkMode = "always";

export function useTeam() {
  return useQuery({
    queryKey: teamKey,
    queryFn: ({ signal }) => request(api.GET("/api/team", { signal })),
    networkMode,
    refetchOnReconnect: true,
  });
}

/** Reads the team again even after a failure, because the list may have changed meanwhile. */
function useTeamChange<Wanted, Answer>(send: (wanted: Wanted) => Promise<Answer>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: send,
    networkMode,
    onSettled: () => queryClient.invalidateQueries({ queryKey: teamKey }),
  });
}

const invitationPath = ({ id }: Invitation) => ({ params: { path: { invitation_id: id } } });

export const useInvite = () =>
  useTeamChange((email: string) => request(api.POST("/api/team/invitations", { body: { email } })));

export const useResend = () =>
  useTeamChange((invitation: Invitation) =>
    request(api.POST("/api/team/invitations/{invitation_id}/resend", invitationPath(invitation))),
  );

export const useCancelInvitation = () =>
  useTeamChange((invitation: Invitation) =>
    request(api.DELETE("/api/team/invitations/{invitation_id}", invitationPath(invitation))),
  );

export const useRemoveCashier = () =>
  useTeamChange(({ user_id }: TeamMember) =>
    request(api.DELETE("/api/team/members/{user_id}", { params: { path: { user_id } } })),
  );

const codeOf = (error: Error) => (error instanceof ApiError ? error.code : "UNKNOWN");

export const isRefusedAddress = (error: Error) => codeOf(error) === "VALIDATION";

export function teamProblem(error: Error) {
  switch (codeOf(error)) {
    case "LIMIT_REACHED":
      return error.message;
    case "NOT_FOUND":
      return "It may have changed in the meantime. This page now shows the latest team.";
    case "NETWORK":
      return "We couldn’t reach the server. Check your connection and try again.";
    default:
      return "Something went wrong on our side. Try again.";
  }
}
