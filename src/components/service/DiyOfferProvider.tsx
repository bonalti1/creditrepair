"use client";

import { createContext, useContext } from "react";

// Whether Credalti DIY is offered to the public right now (the switch on
// /equipo/planes, src/lib/service/diyLaunch.ts). The root layout reads it on
// the server for every request and hands it down, so client screens (the
// signup chat, onboarding, the video page, My option) follow the switch on
// their first paint. Off unless a provider says otherwise.

const DiyOfferContext = createContext(false);

export default function DiyOfferProvider({ offered, children }: { offered: boolean; children: React.ReactNode }) {
  return <DiyOfferContext.Provider value={offered}>{children}</DiyOfferContext.Provider>;
}

/** True only while an administrator has DIY turned on for the public. */
export function useDiyOffered(): boolean {
  return useContext(DiyOfferContext);
}
