import { useQuery } from "@tanstack/react-query";
import { TriangleAlert } from "lucide-react";
import { cn } from "../lib/cn.ts";
import { useShop } from "../lib/shop.ts";
import { Loading, Skeleton } from "./Loading.tsx";
import { Button } from "./ui/Button.tsx";
import { StatusBadge } from "./ui/StatusBadge.tsx";

const BORDER = 4;

type QrCodeProps = {
  data: string;
  label: string;
  className?: string;
};

/** For the shop's own PayNow QR, use `SystemPayNowQr`. */
export function QrCode({ data, label, className }: QrCodeProps) {
  const {
    data: qr,
    isError,
    refetch,
  } = useQuery({
    queryKey: ["qr", data],
    queryFn: async () => (await import("../lib/qr.ts")).drawQr(data),
    staleTime: Infinity,
    networkMode: "always",
  });
  const box = cn("aspect-square w-67 max-w-full rounded-tile", className);

  if (qr) {
    const side = qr.size + 2 * BORDER;
    return (
      <svg
        role="img"
        aria-label={label}
        viewBox={`${-BORDER} ${-BORDER} ${side} ${side}`}
        shapeRendering="crispEdges"
        className={cn("always-light block", box)}
      >
        <path d={qr.path} fill="currentColor" />
      </svg>
    );
  }
  if (isError) {
    return (
      <div
        role="alert"
        className={cn("flex flex-col items-center justify-center gap-3 bg-muted p-4", box)}
      >
        <p className="text-center font-semibold">The QR didn’t load.</p>
        <Button variant="outline" size="small" onClick={() => void refetch()}>
          Try again
        </Button>
      </div>
    );
  }
  return (
    <Loading label="Loading QR" className={box}>
      <Skeleton className={cn(box, "w-full")} />
    </Loading>
  );
}

/** Moves real money. Until the shop is known not to be the demo, it is labelled as one. */
export function SystemPayNowQr({ className, ...props }: QrCodeProps) {
  const { data: shop } = useShop();
  const isDemo = shop?.is_demo ?? true;
  return (
    <div className="flex max-w-full flex-col items-center gap-4">
      <QrCode className={className} {...props} />
      {isDemo && (
        <StatusBadge tone="problem" icon={TriangleAlert} size="large">
          Demo: do not pay
        </StatusBadge>
      )}
    </div>
  );
}
