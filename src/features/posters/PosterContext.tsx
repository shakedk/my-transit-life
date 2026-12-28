"use client";

import { createContext, useContext } from "react";

/**
 * The poster on screen: its Firestore ID once known, and whether the
 * signed-in user may edit it (only its owner may).
 */
export const PosterContext = createContext<{
  posterID?: string;
  canEdit: boolean;
}>({ canEdit: false });

export const usePosterContext = () => useContext(PosterContext);
