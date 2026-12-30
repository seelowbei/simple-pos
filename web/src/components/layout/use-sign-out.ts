import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useLocation, useNavigate } from "react-router";
import { api, ApiError, request } from "../../lib/api.ts";

export const signOutKey = ["sign-out"];

async function signOutOfServer() {
  try {
    await request(api.POST("/api/auth/logout"));
  } catch (error) {
    if (!(error instanceof ApiError && error.code === "NOT_SIGNED_IN")) throw error;
  }
}

export function useSignOut() {
  const navigate = useNavigate();
  const page = useLocation().key;
  const queryClient = useQueryClient();
  const signOut = useMutation<void, Error, string>({
    mutationKey: signOutKey,
    mutationFn: signOutOfServer,
    onSuccess: async () => {
      sessionStorage.clear();
      await navigate("/login");
      queryClient.clear();
    },
  });
  return {
    onSignOut: () => signOut.mutate(page),
    signingOut: signOut.isPending,
    signOutFailed: signOut.isError && signOut.variables === page,
  };
}
