import { AmountList, AmountRow } from "../../components/AmountList.tsx";
import { Notice } from "../../components/ui/Notice.tsx";
import { Table, TableCell, TableHead, TableRow } from "../../components/ui/Table.tsx";
import { formatCents } from "../../lib/money.ts";
import {
  demoMark,
  discountRows,
  formatDate,
  gstNote,
  gstRow,
  invoiceTitle,
  paidBy,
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
        <h1 className="text-2xl leading-tight font-semibold wrap-anywhere">{invoice.shop_name}</h1>
        <div className="mt-1 text-[15px] leading-snug wrap-anywhere text-muted-foreground">
          {invoice.shop_address && <p className="whitespace-pre-line">{invoice.shop_address}</p>}
          {invoice.gst_registered && <p>GST reg. no. {invoice.gst_reg_no}</p>}
        </div>
      </header>

      <section className="mt-5 border-t border-b border-t-foreground py-3.5">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 text-lg font-semibold">
          <h2>{invoiceTitle(invoice)}</h2>
          <p className="tabular-nums">{invoice.invoice_no}</p>
        </div>
        <dl className="mt-1.5 space-y-1 text-[15px]">
          <Detail label="Date" value={formatDate(invoice.issued_at)} />
          <Detail label="Payment" value={paidBy[invoice.payment_method]} />
        </dl>
      </section>

      <Table className="mt-3">
        <thead>
          <tr>
            <TableHead className="border-foreground pl-0">Item</TableHead>
            <TableHead className="border-foreground pr-0 text-right">Amount</TableHead>
          </tr>
        </thead>
        <tbody>
          {invoice.lines.map((line, index) => (
            <TableRow key={index} className="align-top last:border-b">
              <TableCell className="pl-0 wrap-anywhere">
                {line.name}{" "}
                <span className="block text-sm text-muted-foreground tabular-nums">
                  {line.qty} × {formatCents(line.unit_price_cents)}
                </span>
              </TableCell>
              <TableCell className="pr-0 text-right tabular-nums">
                {formatCents(line.amount_cents)}
              </TableCell>
            </TableRow>
          ))}
        </tbody>
      </Table>

      <AmountList className="mt-3">
        {discountRows(invoice).map(({ label, cents }) => (
          <AmountRow
            key={label}
            label={<span className="text-muted-foreground">{label}</span>}
            cents={cents}
          />
        ))}
        <div className="flex items-baseline justify-between gap-4 mt-2.5 border-t border-foreground pt-2.5 text-2xl font-semibold first:mt-0 first:border-t-0 first:pt-0">
          <dt>Total</dt>
          <dd className="tabular-nums">{formatCents(invoice.totals.total_cents)}</dd>
        </div>
        {gst && <AmountRow tone="muted" {...gst} />}
      </AmountList>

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

      {invoice.gst_registered && <p className="mt-4 text-sm text-muted-foreground">{gstNote}</p>}
    </article>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right">{value}</dd>
    </div>
  );
}
