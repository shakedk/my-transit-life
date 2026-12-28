"use client";

import { QueryClientProvider } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { ThemeUIProvider } from "theme-ui";
import { AppWrapper } from "../src/context/state";
import { makeQueryClient } from "../src/lib/api/queryClient";
import theme from "../styles/theme";
import EmotionRegistry from "./EmotionRegistry";

export default function Providers({ children }: { children: ReactNode }) {
  const [queryClient] = useState(makeQueryClient);
  return (
    <EmotionRegistry>
      <QueryClientProvider client={queryClient}>
        <AppWrapper>
          <ThemeUIProvider theme={theme}>{children}</ThemeUIProvider>
        </AppWrapper>
      </QueryClientProvider>
    </EmotionRegistry>
  );
}
