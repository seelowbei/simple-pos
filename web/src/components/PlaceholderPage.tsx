import { PhoneMenuHeader } from "./layout/PhoneMenuHeader.tsx";

/** Stands in for a cashier page until its task in docs/tasks.md is built. */
export function PlaceholderPage({ title }: { title: string }) {
  return (
    <>
      <PhoneMenuHeader title={title} />
      <main className="flex-1 overflow-y-auto p-4 wide:p-6">
        <h1 className="hidden text-3xl font-semibold wide:block">{title}</h1>
        <p className="text-muted-foreground wide:mt-2">This page is not built yet.</p>
      </main>
    </>
  );
}
