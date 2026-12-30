import { Link } from "react-router";
import { ListLink } from "../../components/ListLink.tsx";
import { Loading, SkeletonList, SkeletonTableRows } from "../../components/Loading.tsx";
import { Table, TableCell, TableHead, TableRow } from "../../components/ui/Table.tsx";
import { formatCents } from "../../lib/money.ts";
import { promoLink } from "./promo-link.ts";
import { capitalise, datesText, discountText, minSpendText, usesText } from "./promo-text.ts";
import type { Promo } from "./promos-api.ts";
import { PromoStatus } from "./PromoStatus.tsx";

type PromoListProps = {
  promos: Promo[];
  openId: string | null;
  replace: boolean;
};

export function PromoList({ promos, openId, replace }: PromoListProps) {
  return (
    <>
      <Table className="hidden wide:table">
        <PromoTableHead />
        <tbody>
          {promos.map((promo) => (
            <TableRow
              key={promo.id}
              selected={promo.id === openId}
              className="relative h-16 hover:bg-muted"
            >
              <TableCell>
                <Link
                  to={promoLink(promo.id)}
                  replace={replace}
                  className="block min-w-24 font-semibold wrap-anywhere after:absolute after:inset-0"
                >
                  {promo.code}
                </Link>
              </TableCell>
              <TableCell>
                <PromoStatus status={promo.status} />
              </TableCell>
              <TableCell className="whitespace-nowrap tabular-nums">{usesText(promo)}</TableCell>
              <TableCell>{capitalise(datesText(promo) ?? "any day")}</TableCell>
              <TableCell className="text-right whitespace-nowrap tabular-nums">
                {discountText(promo)}
                {promo.min_spend_cents > 0 && (
                  <span className="block text-sm text-muted-foreground">
                    Min. {formatCents(promo.min_spend_cents)}
                  </span>
                )}
              </TableCell>
            </TableRow>
          ))}
        </tbody>
      </Table>
      <ul className="wide:hidden">
        {promos.map((promo) => (
          <li key={promo.id}>
            <ListLink
              to={promoLink(promo.id)}
              title={promo.code}
              badge={<PromoStatus status={promo.status} />}
              detail={[`${usesText(promo)} used`, datesText(promo), minSpendText(promo)]
                .filter(Boolean)
                .join(", ")}
              value={discountText(promo)}
            />
          </li>
        ))}
      </ul>
      <p className="mt-4 text-[15px] text-muted-foreground">
        A use is counted when the cashier presses Pay, and given back if the unpaid order is
        cancelled. Refunds don’t give it back.
      </p>
    </>
  );
}

export function PromoListLoading() {
  return (
    <Loading>
      <Table className="hidden wide:table">
        <PromoTableHead />
        <tbody>
          <SkeletonTableRows columns={5} />
        </tbody>
      </Table>
      <div className="wide:hidden">
        <SkeletonList />
      </div>
    </Loading>
  );
}

function PromoTableHead() {
  return (
    <thead>
      <tr>
        <TableHead>Code</TableHead>
        <TableHead className="w-1/6">Status</TableHead>
        <TableHead className="w-1/6">Use</TableHead>
        <TableHead className="w-1/5">Dates</TableHead>
        <TableHead className="w-1/6 text-right">Value</TableHead>
      </tr>
    </thead>
  );
}
