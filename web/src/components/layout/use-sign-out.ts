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

// Unlike "Sign out", this fails without a session, because other devices may still have theirs.
const signOutEverywhere = () => request(api.POST("/api/auth/logout-everywhere"));

export function useSignOut({ everywhere = false } = {}) {
  const navigate = useNavigate();
  const page = useLocation().key;
  const queryClient = useQueryClient();
  const signOut = useMutation<void, Error, string>({
    mutationKey: signOutKey,
    mutationFn: everywhere ? signOutEverywhere : signOutOfServer,
    networkMode: "always",
    onSuccess: async () => {
      sessionStorage.clear();
      await navigate("/login", { state: { signedOutEverywhere: everywhere } });
      queryClient.clear();
    },
  });
  const signOutError = signOut.variables === page ? signOut.error : null;
  return {
    onSignOut: () => signOut.mutate(page),
    signingOut: signOut.isPending,
    signOutError,
    signOutFailed: signOutError !== null,
  };
}
