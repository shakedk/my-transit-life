"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Button } from "theme-ui";

const OpenForPrintButton = () => {
  const pathname = usePathname();
  const params = new URLSearchParams(useSearchParams()?.toString());
  params.set("printMode", "true");
  return (
    <Link href={`${pathname}?${params}`} target="_blank">
      <Button>Open for Print</Button>
    </Link>
  );
};
export default OpenForPrintButton;
