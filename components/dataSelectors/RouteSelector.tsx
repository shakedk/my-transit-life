import { useState } from "react";
import Select from "react-select";
import { useRouteData, useRoutes } from "../../src/features/networks/api";

interface Option {
  value: string;
  label: string;
}

interface RouteSelectorProps {
  networkId: string;
}

const RouteSelector = ({ networkId }: RouteSelectorProps) => {
  const { data: ptRoutes = [], error: routesError } = useRoutes(networkId);
  const [selectedRoute, setSelectedRoute] = useState<Option | null>(null);
  const { data: routeData = null, error: routeDataError } = useRouteData(
    selectedRoute?.value,
  );
  if (routesError) console.error(routesError);
  if (routeDataError) console.error(routeDataError);

  const handleRouteChange = (selectedOption: Option | null) => {
    setSelectedRoute(selectedOption);
  };

  const routeOptions: Option[] = ptRoutes.map((route) => ({
    value: route.routeId,
    label: route.routeName,
  }));

  return (
    <div>
      <label htmlFor="route-select">Select a Route:</label>
      <Select
        id="route-select"
        options={routeOptions}
        onChange={handleRouteChange}
        value={selectedRoute}
        placeholder="Select"
        isClearable
        isSearchable
      />
      {routeData && (
        <div>
          <h4>Route Name: {routeData.routeName}</h4>
          <p>Route ID: {routeData.routeId}</p>
          {/* Display routePath and routeStops as needed */}
        </div>
      )}
    </div>
  );
};

export default RouteSelector;
