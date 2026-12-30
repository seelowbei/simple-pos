/** Stands in for an item ID in the address while adding an item. */
export const NEW_ITEM = "new";

/** The open item is in the address, so the browser's Back button closes it. */
export const itemLink = (id: string) => `/items?item=${encodeURIComponent(id)}`;
