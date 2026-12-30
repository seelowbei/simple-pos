import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Check } from "lucide-react";
import { useLocation, useNavigate, useSearchParams } from "react-router";
import { AppBanner } from "../../components/layout/AppBanner.tsx";
import { Button } from "../../components/ui/Button.tsx";
import { buttonVariants } from "../../components/ui/button-variants.ts";
import { Notice } from "../../components/ui/Notice.tsx";
import { api, ApiError, request, type Schemas } from "../../lib/api.ts";
import { useEnvironment } from "../../lib/environment.ts";
import { askAboutInvitations, saveMe } from "../../lib/shop.ts";

const legalLink = "font-semibold text-foreground underline";

function demoProblem(error: Error) {
  const code = error instanceof ApiError ? error.code : "UNKNOWN";
  if (code === "LIMIT_REACHED") {
    return "You’ve reached today’s limit for the demo. Try again tomorrow, or sign in with Google.";
  }
  if (code === "NETWORK") return "Check your connection and try again.";
  return "Something went wrong. Try again in a moment.";
}

export default function LoginPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [search] = useSearchParams();
  const legalSite =
    useEnvironment() === "staging" ? "https://main-staging.cellow.space" : "https://cellow.space";
  const { state } = useLocation() as {
    state: { signedOut?: boolean; signedOutEverywhere?: boolean; accountDeleted?: boolean } | null;
  };
  const done =
    (state?.accountDeleted && "Your account was deleted.") ||
    (state?.signedOutEverywhere && "You’re signed out on every device.");

  const demo = useMutation({
    mutationFn: (role: Schemas["DemoStart"]["role"]) =>
      request(api.POST("/api/auth/demo", { body: { role } })),
    onSuccess: async (me) => {
      await saveMe(queryClient, me);
      await navigate("/pos", { replace: true });
    },
  });

  return (
    <div className="flex min-h-dvh flex-col">
      <AppBanner />
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-4 p-6">
        <h1 className="text-[42px] leading-tight font-semibold">Simple POS</h1>
        {done && !demo.isError && !search.has("error") && (
          <p role="status" className="flex items-center gap-2 font-semibold">
            <Check aria-hidden className="size-5 shrink-0" />
            {done}
          </p>
        )}
        {demo.isError ? (
          <Notice tone="problem">
            <strong className="font-semibold">The demo didn’t open.</strong>{" "}
            {demoProblem(demo.error)}
          </Notice>
        ) : search.has("error") ? (
          <Notice tone="problem">
            <strong className="font-semibold">Google sign-in didn’t work.</strong> Try again.
          </Notice>
        ) : (
          state?.signedOut && (
            <Notice tone="warning" alert>
              <strong className="font-semibold">You’ve been signed out.</strong> Sign in again to
              carry on.
            </Notice>
          )
        )}
        <a
          href="/api/auth/google/login"
          onClick={askAboutInvitations}
          className={buttonVariants({ size: "large" })}
        >
          Sign in with Google
        </a>
        <p className="text-center text-sm text-muted-foreground">
          By continuing with Google, you confirm that you are 18 or over and agree to the{" "}
          <a href={`${legalSite}/pos/terms`} target="_blank" rel="noreferrer" className={legalLink}>
            Terms of use
          </a>{" "}
          and the{" "}
          <a
            href={`${legalSite}/pos/privacy`}
            target="_blank"
            rel="noreferrer"
            className={legalLink}
          >
            Privacy policy
          </a>
          .
        </p>
        <Button
          variant="outline"
          size="large"
          busy={demo.isPending}
          onClick={() => demo.mutate("owner")}
        >
          {demo.isPending && demo.variables === "owner" ? "Opening the demo…" : "Try the demo"}
        </Button>
        <Button variant="ghost" busy={demo.isPending} onClick={() => demo.mutate("cashier")}>
          {demo.isPending && demo.variables === "cashier"
            ? "Opening the demo…"
            : "Try it as a cashier"}
        </Button>
      </main>
    </div>
  );
}
