"use client";

import dynamic from "next/dynamic";

/** WebGL needs the browser: load the map on the client only. */
const PrintTestLoader = dynamic(() => import("./PrintTestMap"), { ssr: false });
export default PrintTestLoader;
