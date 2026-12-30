import { Notice } from "../ui/Notice.tsx";

export function SignOutFailed({ className }: { className?: string }) {
  return (
    <Notice tone="problem" className={className}>
      <strong className="font-semibold">You’re still signed in.</strong> Signing out didn’t work.
      Check your connection and try again.
    </Notice>
  );
}
