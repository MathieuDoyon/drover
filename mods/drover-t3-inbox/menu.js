// Modified for Drover from herdr-t3 (Apache-2.0; see NOTICE).
import { openOverlay } from "herdr";
import { hang } from "./trigger.js";

export function openMenu(view, kind, target, cx, mod = "drover-t3-menu", bounds = null) {
  cx.stop_propagation();
  if (view) view.hot = null;
  openOverlay({
    mod, kind: "popup", width: 220, height: 260,
    ...(bounds ? hang(bounds, 220, { align: "end" }) : {}),
    props: { tab: kind, target },
  });
}
