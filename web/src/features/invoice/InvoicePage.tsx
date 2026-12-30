import { FileQuestion } from "lucide-react";
import { useLocation } from "react-router";
import { StateMessage } from "../../components/StateMessage.tsx";
import { Button } from "../../components/ui/Button.tsx";
import { ApiError } from "../../lib/api.ts";
import { DownloadPdf } from "./DownloadPdf.tsx";
import { EmailForm } from "./EmailForm.tsx";
import { InvoiceDocument } from "./InvoiceDocument.tsx";
import { InvoiceLoading } from "./InvoiceLoading.tsx";
import { readToken, useInvoice } from "./use-invoice.ts";

export default function InvoicePage() {
  const token = readToken(useLocation().hash);
  return (
    <div className="always-light min-h-dvh">
      <main className="mx-auto flex min-h-dvh w-full max-w-120 flex-col px-5 py-6">
        {token ? <InvoiceContent key={token} token={token} /> : <InvoiceNotFound />}
      </main>
    </div>
  );
}

function InvoiceContent({ token }: { token: string }) {
  const { data: invoice, error, refetch } = useInvoice(token);

  if (error instanceof ApiError && (error.code === "NOT_FOUND" || error.code === "VALIDATION")) {
    return <InvoiceNotFound />;
  }
  if (invoice) {
    return (
      <>
        <InvoiceDocument invoice={invoice} />
        <div className="mt-6 space-y-6 print:hidden">
          <DownloadPdf invoice={invoice} />
          {!invoice.is_demo_shop && <EmailForm token={token} emailsLeft={invoice.emails_left} />}
        </div>
      </>
    );
  }
  if (error) {
    return (
      <StateMessage
        heading="h1"
        tone="problem"
        title="The invoice didn’t load"
        detail="Check your connection, then try again."
        action={<Button onClick={() => void refetch()}>Try again</Button>}
      />
    );
  }
  return <InvoiceLoading />;
}

function InvoiceNotFound() {
  return (
    <StateMessage
      heading="h1"
      alert
      icon={FileQuestion}
      title="We can’t find that invoice"
      detail="Check that you opened the whole link, or ask the shop for it again. Demo shop invoices are deleted every night."
    />
  );
}
