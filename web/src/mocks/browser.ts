import { getResponse } from "msw";
import { network } from "virtual:msw";
import { handlers } from "./handlers/index.ts";

network.configure({ handlers, onUnhandledFrame: "bypass" });

try {
  await network.enable();
} catch (error) {
  // Some embedded browsers cannot run a service worker. This answers fetch calls, but not <img>.
  console.warn("Mocking fetch only, because the service worker did not start.", error);
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const request = new Request(input, init);
    return (await getResponse(handlers, request.clone())) ?? realFetch(request);
  };
}
