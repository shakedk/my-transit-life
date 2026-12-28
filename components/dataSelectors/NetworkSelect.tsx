import { useState } from "react";
import Select from "react-select";
import { useNetworks } from "../../src/features/networks/api";
import type { IPtNetwork } from "../../src/types";

interface Option {
  value: string;
  label: string;
}

interface NetworkSelectProps {
  onSelectChange: (selectedNetwork: IPtNetwork | null) => void;
}

const NetworkSelect = ({ onSelectChange }: NetworkSelectProps) => {
  const { data: ptNetworks = [], isPending, error } = useNetworks();
  const [selectedNetwork, setSelectedNetwork] = useState<Option | null>(null);
  if (error) console.error(error);
  const isLoading = isPending;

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
