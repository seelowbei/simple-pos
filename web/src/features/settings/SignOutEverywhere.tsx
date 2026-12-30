import { useSignOut } from "../../components/layout/use-sign-out.ts";
import { Button } from "../../components/ui/Button.tsx";
import { Notice } from "../../components/ui/Notice.tsx";
import { ApiError } from "../../lib/api.ts";

export function SignOutEverywhere() {
  const { onSignOut, signingOut, signOutError } = useSignOut({ everywhere: true });
  const offline = signOutError instanceof ApiError && signOutError.code === "NETWORK";
  return (
    <section className="space-y-4">
      <h2 className="text-xl font-semibold">Sign out everywhere</h2>
      <p className="text-muted-foreground">
        Signs you out on every device, including this one. Use it if you lost a device or left one
        signed in.
      </p>
      {signOutError && (
        <Notice tone="problem">
          <strong className="font-semibold">Not signed out.</strong>{" "}
          {offline
            ? "We couldn’t reach the server. Check your connection and try again."
            : "Something went wrong on our side. Try again."}
        </Notice>
      )}
      <Button variant="outline" size="large" busy={signingOut} onClick={onSignOut}>
        {signingOut ? "Signing out…" : "Sign out everywhere"}
      </Button>
    </section>
  );
}
