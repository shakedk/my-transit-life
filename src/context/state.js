import { createContext, useContext } from "react";

const AppContext = createContext();

export function AppWrapper({ children }) {
  const sharedState = {
    showStopBoxes: false,
    // updateShowStopBoxes
  };

  return (
    <AppContext.Provider value={sharedState}>{children}</AppContext.Provider>
  );
}

export function useAppContext() {
  return useContext(AppContext);
}
