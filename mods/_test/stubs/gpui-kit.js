// Render is not under test: any element is a chainable no-op.
import { el } from "./el.js";
export const div = el, image = el;
export const svg = (path) => { globalThis.__rec?.svgs?.push(path); return el(); }; // the path of each icon drawn, for a test that watches a render
export class View {}
