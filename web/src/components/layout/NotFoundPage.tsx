import { Search } from "lucide-react";
import { Link } from "react-router";
import { StateMessage } from "../StateMessage.tsx";
import { buttonVariants } from "../ui/button-variants.ts";
import { PhoneMenuHeader } from "./PhoneMenuHeader.tsx";

export default function NotFoundPage() {
  return (
    <>
      <PhoneMenuHeader />
      <main className="flex flex-1 flex-col overflow-y-auto p-4 wide:p-6">
        <StateMessage
          heading="h1"
          icon={Search}
          title="We can’t find that page"
          detail="The link may be wrong, or the demo shop may have been reset."
          action={
            <Link to="/pos" className={buttonVariants({ size: "large" })}>
              Go to Sell
            </Link>
          }
        />
      </main>
    </>
  );
}
