import { Link } from "react-router";
import { PhoneMenuHeader } from "./PhoneMenuHeader.tsx";

export default function NotFoundPage() {
  return (
    <>
      <PhoneMenuHeader title="Page not found" />
      <main className="flex-1 space-y-3 p-4 wide:p-6">
        <h2 className="text-xl font-semibold">We can’t find that page</h2>
        <Link to="/pos" className="inline-flex min-h-11 items-center font-semibold underline">
          Go to Sell
        </Link>
      </main>
    </>
  );
}
