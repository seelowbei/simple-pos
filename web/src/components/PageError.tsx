import { StateMessage } from "./StateMessage.tsx";
import { Button } from "./ui/Button.tsx";

export function PageError() {
  return (
    <main className="flex min-h-dvh flex-col p-4">
      <PageErrorMessage />
    </main>
  );
}

export function PageErrorMessage() {
  return (
    <StateMessage
      heading="h1"
      tone="problem"
      title="This page didn’t open"
      detail="Try again. If it still doesn’t open, check your connection."
      action={
        <Button size="large" onClick={() => window.location.reload()}>
          Try again
        </Button>
      }
    />
  );
}
