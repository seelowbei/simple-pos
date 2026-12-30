import { AmountList, AmountRow } from "../../components/AmountList.tsx";
import { Notice } from "../../components/ui/Notice.tsx";
import { Table, TableCell, TableHead, TableRow } from "../../components/ui/Table.tsx";
import { formatCents } from "../../lib/money.ts";
import {
  demoMark,
  discountRows,
  formatDate,
  gstRow,
  invoiceTitle,
  paymentNote,
  refundRows,
  type Invoice,
} from "./invoice-text.ts";

export function InvoiceDocument({ invoice }: { invoice: Invoice }) {
  const gst = gstRow(invoice);
  const refunds = refundRows(invoice);

  return (
    <article>
      {invoice.is_demo_shop && (
        <div className="mb-4">
          <Notice tone="warning">
            <strong>{demoMark.label}</strong> {demoMark.text}
          </Notice>
        </div>
      )}

      <header>
        <h1 className="text-3xl leading-tight font-semibold wrap-anywhere">{invoice.shop_name}</h1>
        <div className="mt-1 text-[15px] leading-snug wrap-anywhere text-muted-foreground">
          {invoice.shop_address && <p className="whitespace-pre-line">{invoice.shop_address}</p>}
          {invoice.gst_registered && <p>GST reg. no. {invoice.gst_reg_no}</p>}
        </div>
      </header>

      <section className="mt-4 border-y border-foreground py-3.5">
        <h2 className="text-lg font-semibold">{invoiceTitle(invoice)}</h2>
        <dl className="mt-1 space-y-1">
          <Detail label="Invoice" value={invoice.invoice_no} />
          <Detail label="Date" value={formatDate(invoice.issued_at)} />
        </dl>
      </section>

      <Table className="mt-3">
        <thead>
          <tr>
            <TableHead className="pl-0">Item</TableHead>
            <TableHead className="text-right">Qty</TableHead>
            <TableHead className="pr-0 text-right">Amount</TableHead>
          </tr>
        </thead>
        <tbody>
          {invoice.lines.map((line, index) => (
            <TableRow key={index} className="align-top">
              <TableCell className="pl-0 wrap-anywhere">
                <span className="font-semibold">{line.name}</span>{" "}
                {line.qty > 1 && (
                  <span className="inline-block text-sm text-muted-foreground tabular-nums">
                    {formatCents(line.unit_price_cents)} each
                  </span>
                )}
              </TableCell>
              <TableCell className="text-right tabular-nums">{line.qty}</TableCell>
              <TableCell className="pr-0 text-right tabular-nums">
                {formatCents(line.amount_cents)}
              </TableCell>
            </TableRow>
          ))}
        </tbody>
      </Table>

      <AmountList className="mt-3">
        {discountRows(invoice).map((row) => (
          <AmountRow key={row.label} {...row} />
        ))}
        <div className="flex items-baseline justify-between gap-4 font-semibold">
          <dt className="text-lg">Total</dt>
          <dd className="text-[40px] leading-none tabular-nums">
            {formatCents(invoice.totals.total_cents)}
          </dd>
        </div>
        {gst && <AmountRow tone="muted" {...gst} />}
      </AmountList>
      <p className="mt-1.5 text-[15px] text-muted-foreground">{paymentNote(invoice)}</p>

      {refunds.length > 0 && (
        <section className="mt-4 border-t border-foreground pt-3.5">
          <h2 className="text-lg font-semibold">Refunds</h2>
          {refunds.map(({ refund, gst }, index) => (
            <AmountList key={index} className="mt-2 space-y-0.5">
              <AmountRow {...refund} />
              {gst && <AmountRow tone="muted" {...gst} />}
            </AmountList>
          ))}
        </section>
      )}
    </article>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4">
      <dt>{label}</dt>
      <dd className="text-right">{value}</dd>
    </div>
  );
}
