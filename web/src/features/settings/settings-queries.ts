import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, request, type Schemas } from "../../lib/api.ts";

const settingsKey = ["settings"];

// "always" makes a request fail at once when offline, instead of waiting without a message.
const networkMode = "always";

export function useSettings() {
  return useQuery({
    queryKey: settingsKey,
    queryFn: ({ signal }) => request(api.GET("/api/settings", { signal })),
    networkMode,
  });
}

export function useSaveSettings() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: Schemas["SettingsUpdate"]) => request(api.PATCH("/api/settings", { body })),
    networkMode,
    onSuccess: (saved) => {
      queryClient.setQueryData(settingsKey, saved);
      void queryClient.invalidateQueries({ queryKey: ["shop"] });
    },
  });
}
