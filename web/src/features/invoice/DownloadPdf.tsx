import { useState } from "react";
import { Button } from "../../components/ui/Button.tsx";
import { Notice } from "../../components/ui/Notice.tsx";
import type { Invoice } from "./invoice-text.ts";

type State = "ready" | "busy" | "failed";

export function DownloadPdf({ invoice }: { invoice: Invoice }) {
  const [state, setState] = useState<State>("ready");

  async function download() {
    setState("busy");
    try {
      const { buildInvoicePdf } = await import("./invoice-pdf.ts");
      saveFile(buildInvoicePdf(invoice), `${invoice.invoice_no}.pdf`);
      setState("ready");
    } catch {
      setState("failed");
    }
  }

  return (
    <div className="space-y-3">
      {state === "failed" && (
        <Notice tone="problem">
          The PDF wasn’t made. Check your connection, reload this page and try again.
        </Notice>
      )}
      <Button
        size="large"
        className="w-full"
        busy={state === "busy"}
        onClick={() => void download()}
      >
        {state === "busy" ? "Making PDF…" : "Download PDF"}
      </Button>
    </div>
  );
}

function saveFile(file: Blob, name: string) {
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  // Safari starts the download after the click returns.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
