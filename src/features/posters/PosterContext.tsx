"use client";

import { createContext, useContext } from "react";

/** The poster being edited: its Firestore ID once it is known. */
export const PosterContext = createContext<{ posterID?: string }>({});

export const usePosterContext = () => useContext(PosterContext);
