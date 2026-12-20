// Modified for Drover from herdr-t3 (Apache-2.0; see NOTICE).
import { shared, setShared } from "herdr";

export const KEY = { focus: "drover-t3.focus", pins: "drover-t3.pins" };
export const closedKey = (mod, popup) => popup ? `${mod}.${popup}Closed` : `${mod}.closed`;
export const picks = () => shared("drover-t3-tabs.picks") ?? 0;
export const picked = () => setShared("drover-t3-tabs.picks", picks() + 1);
