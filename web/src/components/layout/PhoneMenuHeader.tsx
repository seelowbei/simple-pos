import { AppBanner } from "./AppBanner.tsx";
import { PhoneHeader } from "./PhoneHeader.tsx";
import { PhoneMenu } from "./PhoneMenu.tsx";
import { useMenu } from "./use-menu.ts";

type PhoneMenuHeaderProps = {
  title?: string;
};

export function PhoneMenuHeader({ title }: PhoneMenuHeaderProps) {
  const { isDemo, ...menu } = useMenu();
  return (
    <PhoneHeader title={title ?? menu.shopName}>
      <PhoneMenu {...menu} banner={<AppBanner isDemo={isDemo} />} />
    </PhoneHeader>
  );
}
