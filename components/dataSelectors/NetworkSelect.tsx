import axios from "axios";
import React, { useEffect, useState } from "react";
import Select from "react-select";
import { IPtNetwork } from "../../src/types";

interface Option {
  value: string;
  label: string;
}

interface NetworkSelectProps {
  onSelectChange: (selectedNetwork: IPtNetwork | null) => void;
}

const NetworkSelect = ({ onSelectChange }: NetworkSelectProps) => {
  const [ptNetworks, setPtNetworks] = useState<IPtNetwork[]>([]);
  const [selectedNetwork, setSelectedNetwork] = useState<Option | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  useEffect(() => {
    async function fetchData() {
      try {
        const res = await axios.get<IPtNetwork[]>(
          "/api/dataProvider/ptNetworks",
        );
        setPtNetworks(res.data);
      } catch (error) {
        console.error(error);
      } finally {
        setIsLoading(false);
      }
    }

    fetchData();
  }, []);

  const handleSelectChange = (selectedOption: Option | null) => {
    const selectedNetworkId = selectedOption?.value;
    const selectedNetwork = ptNetworks.find(
      (network) => network.networkId === selectedNetworkId,
    );
    setSelectedNetwork(selectedOption || null);
    onSelectChange(selectedNetwork || null);
  };

  const options: Option[] = ptNetworks.map((network) => ({
    value: network.networkId,
    label: network.networkName,
  }));

  return (
    <Select
      options={options}
      onChange={handleSelectChange}
      value={selectedNetwork}
      placeholder={isLoading ? "Loading..." : "Select a Network"}
      isSearchable
      isDisabled={isLoading}
    />
  );
};

export default NetworkSelect;
