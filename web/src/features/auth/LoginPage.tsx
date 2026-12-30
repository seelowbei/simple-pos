import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Check } from "lucide-react";
import { useLocation, useNavigate, useSearchParams } from "react-router";
import { AppBanner } from "../../components/layout/AppBanner.tsx";
import { buttonVariants } from "../../components/ui/button-variants.ts";
import { Notice } from "../../components/ui/Notice.tsx";
import { api, ApiError, request, type Schemas } from "../../lib/api.ts";
import { useEnvironment } from "../../lib/environment.ts";
import { askAboutInvitations, saveMe } from "../../lib/shop.ts";
import { DemoButton } from "./DemoButton.tsx";
import { GoogleLogo } from "./GoogleLogo.tsx";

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
      <main className="mx-auto flex w-full flex-1 flex-col wide:max-w-270 wide:flex-row wide:items-center wide:gap-18 wide:p-6">
        <div className="flex flex-col gap-4 px-6 pt-8 pb-6 wide:flex-1 wide:p-0">
          <div className="flex items-center gap-3.5 wide:mb-4 wide:flex-col wide:items-start wide:gap-6">
            <img
              src="/favicon.svg"
              alt=""
              className="size-12 rounded-xl ring-border wide:size-18 wide:rounded-2xl dark:ring-1"
            />
            <div>
              <h1 className="text-[32px] leading-tight font-semibold wide:text-5xl">Simple POS</h1>
              <p className="hidden text-lg text-muted-foreground wide:mt-2 wide:block">
                A point of sale for small shops in Singapore.
              </p>
            </div>
          </div>
          {done && !demo.isError && !search.has("error") && (
            <p
              role="status"
              className="flex items-center gap-2.5 rounded-button bg-muted px-3.5 py-3 font-semibold"
            >
              <Check aria-hidden className="size-5 shrink-0" />
              {done}
            </p>
          )}
          {!demo.isError &&
            (search.has("error") ? (
              <Notice tone="problem">
                <strong className="font-semibold">Google sign-in didn’t work.</strong> Try again.
              </Notice>
            ) : (
              state?.signedOut && (
                <Notice tone="warning" alert>
                  <strong className="font-semibold">You’ve been signed out.</strong> Sign in again
                  to carry on.
                </Notice>
              )
            ))}
          <h2 className="text-2xl font-semibold wide:hidden">Your own shop</h2>
          <a
            href="/api/auth/google/login"
            onClick={askAboutInvitations}
            className={buttonVariants({ size: "large" })}
          >
            <GoogleLogo />
            Sign in with Google
          </a>
          <p className="text-sm text-balance text-muted-foreground">
            By continuing with Google, you confirm that you are 18 or over and agree to the{" "}
            <a
              href={`${legalSite}/pos/terms`}
              target="_blank"
              rel="noreferrer"
              className={legalLink}
            >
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
        </div>
        <section
          aria-labelledby="demo-shop"
          className="flex flex-1 flex-col gap-3.5 bg-muted p-6 wide:rounded-tile wide:p-10"
        >
          <h2 id="demo-shop" className="text-2xl font-semibold wide:text-[28px]">
            The demo shop
          </h2>
          <p className="mb-1 text-muted-foreground">
            No account needed. The demo shop is shared and resets at 4:00&nbsp;am.
          </p>
          {demo.isError && (
            <Notice tone="problem">
              <strong className="font-semibold">The demo didn’t open.</strong>{" "}
              {demoProblem(demo.error)}
            </Notice>
          )}
          <DemoButton
            title="Try it as the owner"
            description="Sell, manage items and see reports"
            image="/demo-items/kaya-toast-set.svg"
            opening={demo.isPending && demo.variables === "owner"}
            busy={demo.isPending}
            onClick={() => demo.mutate("owner")}
          />
          <DemoButton
            title="Try it as a cashier"
            description="Take orders and payments"
            image="/demo-items/kopi-o.svg"
            opening={demo.isPending && demo.variables === "cashier"}
            busy={demo.isPending}
            onClick={() => demo.mutate("cashier")}
          />
        </section>
      </main>
    </div>
  );
}
