import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "../../lib/api/apiFetch";
import type { IPtNetwork, IRoute } from "../../types";

const FIVE_MINUTES = 5 * 60 * 1000;

export function useNetworks() {
  return useQuery({
    queryKey: ["networks"],
    staleTime: FIVE_MINUTES,
    queryFn: ({ signal }) =>
      apiFetch<IPtNetwork[]>("/api/dataProvider/ptNetworks", { signal }),
  });
}

/** Switching networks aborts the request for the previous one. */
export function useRoutes(networkId?: string) {
  return useQuery({
    queryKey: ["routes", networkId],
    enabled: Boolean(networkId),
    staleTime: FIVE_MINUTES,
    queryFn: ({ signal }) =>
      apiFetch<IRoute[]>(
        `/api/dataProvider/ptRoutes?networkId=${encodeURIComponent(networkId ?? "")}`,
        { signal },
      ),
  });
}

export function useRouteData(routeId?: string) {
  return useQuery({
    queryKey: ["routeData", routeId],
    enabled: Boolean(routeId),
    staleTime: FIVE_MINUTES,
    queryFn: ({ signal }) =>
      apiFetch<IRoute>(
        `/api/dataProvider/routeData?routeId=${encodeURIComponent(routeId ?? "")}`,
        { signal },
      ),
  });
}
