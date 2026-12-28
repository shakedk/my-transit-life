import { getDb } from "../../server/db";
import type { IPtNetwork, IRoute } from "../../types";
import type { IDataAccess } from "./dataAccess";

export class TransitDataAccess implements IDataAccess {
  initialized = false;
  API_KEY: string | undefined;
  BASE_URL: string;

  constructor() {
    this.BASE_URL = "https://external.transitapp.com/v3/public";
    if (!this.initialized) {
      if (process.env.NODE_ENV === "development") {
        // this.API_KEY = require("./transitApiKey.json");
        console.log("No transit API KEY");
      } else {
        this.API_KEY = process.env.TRANSIT_API_KEY;
      }
      this.initialized = true;
    }
  }

  async getAvailableNetworks(): Promise<IPtNetwork[]> {
    const dbNetworks = await getDb()
      .collection("ptNetworks")
      .doc("networks")
      .get();
    if (dbNetworks.exists) {
      const data = dbNetworks.data() as
        | { updated: string; networks: IPtNetwork[] }
        | undefined;
      const now = new Date();
      const date = new Date(data?.updated ?? 0);
      const diffInMs = now.getTime() - date.getTime();
      const diffInHours = diffInMs / (1000 * 60 * 60);

      if (diffInHours > 72) {
        await getDb().collection("ptNetworks").doc("networks").delete();
      } else {
        return data?.networks ?? [];
      }
    }
    const url = `${this.BASE_URL}/available_networks`;
    const req = {
      method: "GET",
      headers: new Headers({
        apiKey: this.API_KEY ?? "",
      }),
    };
    const response = await fetch(url, req);
    const responseData = (await response.json()) as {
      networks: { network_name: string; network_id: string }[];
    };
    const networkData: IPtNetwork[] = responseData.networks.map((network) => ({
      networkName: network.network_name,
      networkId: network.network_id,
    }));
    const networkDataDeduped = networkData.filter(
      (network, index, all) =>
        all.findIndex((other) => other.networkId === network.networkId) ===
        index,
    );

    await getDb().collection("ptNetworks").doc("networks").set(
      {
        networks: networkDataDeduped,
        updated: new Date().toISOString(),
      },
      { merge: true },
    );
    return networkDataDeduped;
  }

  async getRoutesbyNetworkId(
    networkId: string,
  ): Promise<{ routeName: string; routeId: string }[]> {
    const url = `${this.BASE_URL}/routes_for_network?network_id=${networkId}`;
    const req = {
      method: "GET",
      headers: new Headers({
        apiKey: this.API_KEY ?? "",
      }),
    };
    const response = await fetch(url, req);
    const { routes } = (await response.json()) as {
      routes: {
        route_short_name: string;
        route_long_name: string;
        global_route_id: string;
      }[];
    };
    return routes.map((route) => ({
      routeName: `${route.route_short_name} - ${route.route_long_name}`,
      routeId: route.global_route_id,
    }));
  }

  async getRouteDataByRouteId(routeId: string): Promise<IRoute> {
    const response = await fetch(
      `https://api.example.com/routes/${routeId}/data`,
    );
    const routeData = await response.json();
    return routeData;
  }
}
