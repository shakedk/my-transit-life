import type { Metadata } from "next";
import type { ReactNode } from "react";
import Providers from "./Providers";
import "./globals.css";

export const metadata: Metadata = {
  title: "Transit Life",
  icons: { icon: "/favicon.ico" },
};

const PRELOADED_FONTS = [
  "/fonts/johnston-itc-std-bold.otf",
  "/fonts/FFTransit.ttf",
  "/fonts/AvrileSans-SemiBold.ttf",
  "/fonts/AvrileSans-Medium.ttf",
  "/fonts/AvrileSans-Regular.ttf",
];

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        {PRELOADED_FONTS.map((href) => (
          <link key={href} rel="preload" href={href} as="font" crossOrigin="" />
        ))}
      </head>
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
