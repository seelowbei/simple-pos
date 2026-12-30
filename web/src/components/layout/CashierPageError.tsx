import { PageErrorMessage } from "../PageError.tsx";
import { PhoneMenuHeader } from "./PhoneMenuHeader.tsx";

export default function CashierPageError() {
  return (
    <>
      <PhoneMenuHeader />
      <main className="flex flex-1 flex-col overflow-y-auto p-4 wide:p-6">
        <PageErrorMessage />
      </main>
    </>
  );
}
