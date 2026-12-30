import type { ReactNode, Ref } from "react";
import { DeleteAccount } from "../../components/DeleteAccount.tsx";
import { SignOutFailed } from "../../components/layout/SignOutFailed.tsx";
import { useSignOut } from "../../components/layout/use-sign-out.ts";
import { Button } from "../../components/ui/Button.tsx";
import { Notice } from "../../components/ui/Notice.tsx";
import type { Me } from "../../lib/shop.ts";
import { useLostShopName } from "../../lib/tab-shop.ts";

type PersonPageProps = {
  title: string;
  titleRef?: Ref<HTMLHeadingElement>;
  me: Me;
  children: ReactNode;
};

export function PersonPage({ title, titleRef, me, children }: PersonPageProps) {
  const lostShop = useLostShopName();
  const { onSignOut, signingOut, signOutFailed } = useSignOut();
  return (
    <div className="space-y-5">
      {lostShop && (
        <Notice tone="warning" alert className="wrap-anywhere">
          You no longer have access to {lostShop}.
        </Notice>
      )}
      <h1
        ref={titleRef}
        tabIndex={-1}
        className="text-[32px] leading-tight font-semibold outline-none"
      >
        {title}
      </h1>
      {children}
      <div className="space-y-3 border-t pt-5">
        {signOutFailed && <SignOutFailed />}
        {me.email && (
          <p className="wrap-anywhere text-muted-foreground">
            You’re signed in as <span className="font-semibold text-foreground">{me.email}</span>.
          </p>
        )}
        <Button variant="outline" className="w-full" busy={signingOut} onClick={onSignOut}>
          Sign out
        </Button>
      </div>
      <div className="border-t pt-5">
        <DeleteAccount me={me} quiet />
      </div>
    </div>
  );
}
