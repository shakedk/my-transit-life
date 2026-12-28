import { ThemeUIProvider } from "theme-ui";
import theme from "../styles/theme";

import "./main.css";
import { QueryClientProvider } from "@tanstack/react-query";
import Head from "next/head";
import React, { useState } from "react";
import { AppWrapper } from "../src/context/state"; // import based on where you put it
import { makeQueryClient } from "../src/lib/api/queryClient";

function MyApp({ Component, pageProps }) {
  const [queryClient] = useState(makeQueryClient);
  return (
    <QueryClientProvider client={queryClient}>
      <AppWrapper>
        <Head>
          <link
            rel="preload"
            href="/fonts/johnston-itc-std-bold.otf"
            as="font"
            crossOrigin=""
          />
          <link
            rel="preload"
            href="/fonts/FFTransit.ttf"
            as="font"
            crossOrigin=""
          />
          <link
            rel="preload"
            href="/fonts/AvrileSans-SemiBold.ttf"
            as="font"
            crossOrigin=""
          />
          <link
            rel="preload"
            href="/fonts/AvrileSans-Medium.ttf"
            as="font"
            crossOrigin=""
          />
          <link
            rel="preload"
            href="/fonts/AvrileSans-Regular.ttf"
            as="font"
            crossOrigin=""
          />
        </Head>
        <ThemeUIProvider theme={theme}>
          <Component {...pageProps} />
        </ThemeUIProvider>
      </AppWrapper>
    </QueryClientProvider>
  );
}

export default MyApp;
