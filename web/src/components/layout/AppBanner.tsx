import { useEnvironment } from "../../lib/environment.ts";
import { Banner } from "./Banner.tsx";

const labels = { local: "LOCAL", staging: "STAGING", production: undefined };

/** The environment and demo shop warnings, in one strip. */
export function AppBanner({ isDemo = false }: { isDemo?: boolean }) {
  const environment = useEnvironment();
  const label = environment && labels[environment];
  if (!label && !isDemo) return null;
  return (
    <Banner>
      {label}
      {label && isDemo && " · "}
      {isDemo && (
        <>
          <span className="wide:hidden">Shared demo shop. Resets at 4:00 am.</span>
          <span className="hidden wide:inline">
            You’re in the shared demo shop. Other visitors can see what you add. Everything resets
            at 4:00 am.
          </span>
        </>
      )}
    </Banner>
  );
}
