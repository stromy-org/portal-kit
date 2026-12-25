/**
 * A tenant's logo, from untrusted bytes to something the bar may draw.
 *
 * An SVG is never handed to the browser's own parser. It is read by the small strict parser
 * below into a plain tree that can hold only the elements, attributes and values listed
 * here, and then built with `createElementNS`. That leaves nothing to forget: a script, an
 * event handler or an outside address has no place in the tree. It also keeps the strict
 * policy quiet, since a parsed `style` attribute is a policy violation. A logo's own simple
 * CSS (how the usual drawing tools export fills) becomes presentation attributes.
 *
 * - An element that draws nothing (script, style, title, metadata, an editor's own) is dropped.
 * - Anything else outside the list (text, image, filter, foreignObject, animation) refuses
 *   the whole logo: half a logo is worse than the tenant's name in text.
 */

import { contrast, DARK_BELOW, luminance } from "./index.ts";

interface SvgNode {
  name: string;
  attrs: Record<string, string>;
  children: SvgNode[];
}

export type TenantLogo = { kind: "svg"; root: SvgNode; ratio: number } | { kind: "png"; src: string; ratio: number };

const SVG = "http://www.w3.org/2000/svg";
const MAX_SVG_BYTES = 2 * 1024 * 1024;
const MAX_NODES = 5000;
const MAX_DEPTH = 64;
/** A small file can unpack to a huge picture: this many pixels at most (64 MB in memory). */
const MAX_PNG_PIXELS = 16_000_000;

/** The elements a logo may be drawn with. */
export const SVG_ELEMENTS: ReadonlySet<string> = new Set(
  "svg g defs symbol use path rect circle ellipse line polyline polygon clipPath mask linearGradient radialGradient stop".split(" "),
);
const SHAPES = new Set("path rect circle ellipse line polyline polygon use".split(" "));
/** Dropped with their content: none of them draws. */
const SILENT = new Set("script style title desc metadata".split(" "));
/** Settable by a logo's own CSS and by attribute. */
const PRESENTATION = new Set(
  ("fill fill-opacity fill-rule stroke stroke-width stroke-opacity stroke-linecap stroke-linejoin stroke-miterlimit stroke-dasharray " +
    "stroke-dashoffset opacity color clip-path clip-rule mask stop-color stop-opacity display visibility overflow vector-effect paint-order").split(" "),
);
/** The attributes a logo may carry, beside the presentation ones and a local `href`. */
export const SVG_ATTRIBUTES: ReadonlySet<string> = new Set([
  ...PRESENTATION,
  ...("id d x y x1 y1 x2 y2 cx cy r rx ry fx fy fr width height points transform viewBox preserveAspectRatio offset pathLength " +
    "gradientUnits gradientTransform spreadMethod clipPathUnits maskUnits maskContentUnits").split(" "),
]);
/** The only functions a value may call; `url(#id)` is handled on its own. */
const FUNCTIONS = new Set("rgb rgba hsl hsla matrix translate scale rotate skewX skewY".split(" "));
const LOCAL_URL = /^url\(\s*(["']?)#([\w.:-]+)\1\s*\)$/;
const LOCAL_REF = /^#([\w.:-]+)$/;

class Refused extends Error {}

const ENTITIES: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };
function unescapeXml(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|\w+)?;?/gi, (_, name: string | undefined) => {
    const known = name && Object.hasOwn(ENTITIES, name) && ENTITIES[name];
    if (known) return known;
    const code = name?.startsWith("#") ? Number(name[1] === "x" || name[1] === "X" ? `0${name.slice(1)}` : name.slice(1)) : Number.NaN;
    if (!(code > 0 && code <= 0x10ffff)) throw new Refused("entity");
    return String.fromCodePoint(code);
  });
}

interface Raw {
  name: string;
  attrs: Record<string, string>;
  children: Raw[];
  text: string;
}

/** A strict reader for the XML a logo is written in. Anything unusual is refused, not guessed. */
function parseXml(source: string): Raw {
  const top: Raw = { name: "", attrs: {}, children: [], text: "" };
  const stack = [top];
  const skip = /\s+|<\?[\s\S]*?\?>|<!--[\s\S]*?-->|<!DOCTYPE[^>[]*(?:\[[\s\S]*?\]\s*)?>/iy;
  const cdata = /<!\[CDATA\[([\s\S]*?)\]\]>/y;
  const close = /<\/([\w:.-]+)\s*>/y;
  const open = /<([A-Za-z_][\w:.-]*)((?:\s+[A-Za-z_][\w:.-]*\s*=\s*(?:"[^"<]*"|'[^'<]*'))*)\s*(\/?)>/y;
  const text = /[^<]+/y;
  let at = source.charCodeAt(0) === 0xfeff ? 1 : 0;
  let nodes = 0;
  const take = (pattern: RegExp) => {
    pattern.lastIndex = at;
    const m = pattern.exec(source);
    if (m) at = pattern.lastIndex;
    return m;
  };
  while (at < source.length) {
    const parent = stack[stack.length - 1]!;
    if (take(skip)) continue;
    let m = take(cdata);
    if (m) {
      parent.text += m[1];
      continue;
    }
    if ((m = take(close))) {
      if (stack.length === 1 || parent.name !== m[1]) throw new Refused("unbalanced");
      stack.pop();
      continue;
    }
    if ((m = take(open))) {
      if (++nodes > MAX_NODES || stack.length > MAX_DEPTH) throw new Refused("too many elements");
      const attrs: Record<string, string> = Object.create(null) as Record<string, string>;
      for (const a of m[2]!.matchAll(/([A-Za-z_][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) attrs[a[1]!] = a[2] ?? a[3] ?? "";
      const node: Raw = { name: m[1]!, attrs, children: [], text: "" };
      parent.children.push(node);
      if (!m[3]) stack.push(node);
      continue;
    }
    if ((m = take(text))) {
      parent.text += m[0];
      continue;
    }
    throw new Refused("syntax");
  }
  const root = top.children[0];
  if (stack.length !== 1 || top.children.length !== 1 || root?.name !== "svg" || top.text) throw new Refused("no single svg");
  return root;
}

type Rule = { tag?: string; id?: string; cls?: string; weight: number; set: Array<[string, string]> };

function declarations(text: string): Array<[string, string]> {
  return text.split(";").flatMap((part): Array<[string, string]> => {
    const colon = part.indexOf(":");
    const name = part.slice(0, colon).trim().toLowerCase();
    // A property that is not presentation (a font, an editor's own) draws nothing here.
    if (colon < 0 || !PRESENTATION.has(name)) return [];
    return [[name, part.slice(colon + 1).replace(/\s*!important\s*$/i, "").trim()]];
  });
}

/** The logo's own stylesheet: only `tag`, `.class` and `#id` selectors, lists of them, no at-rule. */
function parseCss(css: string): Rule[] {
  const rules: Rule[] = [];
  const rest = css.replace(/\/\*[\s\S]*?\*\/|<!--|-->/g, "").replace(/([^{}]+)\{([^{}]*)\}/g, (_, selectors: string, body: string) => {
    if (selectors.trim().toLowerCase() === "@font-face") return "";
    const set = declarations(body);
    for (const selector of selectors.split(",")) {
      const m = /^(?:([A-Za-z][\w-]*)|\.([\w-]+)|#([\w-]+))$/.exec(selector.trim());
      if (!m) throw new Refused("selector");
      rules.push({ tag: m[1], cls: m[2], id: m[3], weight: m[3] ? 3 : m[2] ? 2 : 1, set });
    }
    return "";
  });
  if (rest.trim()) throw new Refused("stylesheet");
  return rules.sort((a, b) => a.weight - b.weight); // stable: the later rule of equal weight wins
}

/** A value with only plain characters and known functions, or a reference inside this drawing. */
function safeValue(raw: string): string {
  const value = raw.trim();
  if (LOCAL_URL.test(value)) return value.replace(LOCAL_URL, "url(#$2)");
  if (!/^[\w\s#%.,()+/-]*$/.test(value)) throw new Refused("value");
  for (const call of value.matchAll(/([\w-]*)\s*\(/g)) if (!FUNCTIONS.has(call[1]!)) throw new Refused("function");
  return value;
}

function styleText(raw: Raw): string {
  return raw.name === "style" ? raw.text : raw.children.map(styleText).join("\n");
}

function clean(raw: Raw, rules: Rule[]): SvgNode {
  const attrs: Record<string, string> = {};
  for (const [name, value] of Object.entries(raw.attrs)) {
    if (SVG_ATTRIBUTES.has(name)) attrs[name] = safeValue(unescapeXml(value));
    else if (name === "href" || name === "xlink:href") {
      if (!LOCAL_REF.test(value)) throw new Refused("reference");
      attrs.href = value;
    }
  }
  const classes = (raw.attrs.class ?? "").split(/\s+/);
  for (const rule of rules) {
    if (rule.tag !== undefined ? rule.tag === raw.name : rule.cls !== undefined ? classes.includes(rule.cls) : rule.id === raw.attrs.id) {
      for (const [name, value] of rule.set) attrs[name] = safeValue(value);
    }
  }
  for (const [name, value] of declarations(unescapeXml(raw.attrs.style ?? ""))) attrs[name] = safeValue(value);
  const children = raw.children.flatMap((child): SvgNode[] => {
    if (SVG_ELEMENTS.has(child.name)) return [clean(child, rules)];
    if (SILENT.has(child.name) || child.name.includes(":")) return [];
    throw new Refused(`element ${child.name}`);
  });
  return { name: raw.name, attrs, children };
}

function walk(node: SvgNode, see: (node: SvgNode) => void): void {
  see(node);
  for (const child of node.children) walk(child, see);
}

/** `use` may repeat a drawing, never one that itself repeats: nested uses multiply without end. */
function refuseNestedUse(root: SvgNode): void {
  const repeating = new Set<string>();
  const uses: string[] = [];
  walk(root, (node) => {
    if (node.name === "use") uses.push((node.attrs.href ?? "").slice(1));
    let inside = false;
    walk(node, (n) => (inside ||= n.name === "use"));
    if (inside && node.attrs.id) repeating.add(node.attrs.id);
  });
  if (uses.length > 200 || uses.some((id) => repeating.has(id))) throw new Refused("nested use");
}

/** The logo in these bytes as a safe drawing, or undefined when it cannot be drawn faithfully. */
export function readSvg(bytes: ArrayBuffer): TenantLogo | undefined {
  try {
    if (bytes.byteLength > MAX_SVG_BYTES) return undefined;
    const raw = parseXml(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    const root = clean(raw, parseCss(styleText(raw)));
    const size = (v: string | undefined) => Number(/^\s*([\d.]+)(?:px)?\s*$/.exec(v ?? "")?.[1] ?? Number.NaN);
    const box = root.attrs.viewBox?.split(/[\s,]+/).map(Number) ?? [0, 0, size(root.attrs.width), size(root.attrs.height)];
    const [, , width, height] = box;
    if (box.length !== 4 || box.some((n) => !Number.isFinite(n)) || !(width! > 0) || !(height! > 0)) return undefined;
    let shapes = 0;
    walk(root, (node) => (shapes += Number(SHAPES.has(node.name))));
    if (!shapes) return undefined;
    refuseNestedUse(root);
    // The page sizes it: its own width and height go, its viewBox stays.
    for (const name of ["width", "height", "x", "y", "id"]) delete root.attrs[name];
    root.attrs.viewBox = box.join(" ");
    root.attrs.preserveAspectRatio = "xMinYMid meet";
    return { kind: "svg", root, ratio: width! / height! };
  } catch {
    return undefined;
  }
}

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** A PNG as a `data:` image, or undefined when the bytes are not one. */
export function readPng(bytes: ArrayBuffer): TenantLogo | undefined {
  const data = new Uint8Array(bytes);
  if (data.length < 24 || PNG.some((b, i) => data[i] !== b)) return undefined;
  const view = new DataView(bytes);
  const [width, height] = [view.getUint32(16), view.getUint32(20)];
  if (!width || !height || width * height > MAX_PNG_PIXELS) return undefined;
  let binary = "";
  for (let i = 0; i < data.length; i += 0x8000) binary += String.fromCharCode(...data.subarray(i, i + 0x8000));
  return { kind: "png", src: `data:image/png;base64,${btoa(binary)}`, ratio: width / height };
}

let drawn = 0;

/** The drawing's attributes with its ids made unique on the page, so two logos never mix gradients. */
function attributes(node: SvgNode, prefix: string): Array<[string, string]> {
  return Object.entries(node.attrs).map(([name, value]) => {
    if (name === "id") return [name, prefix + value];
    if (name === "href") return [name, `#${prefix}${value.slice(1)}`];
    return [name, value.replace(/^url\(#/, `url(#${prefix}`)];
  });
}

/** A fresh inline element for the page. */
export function drawSvg(logo: TenantLogo & { kind: "svg" }): SVGElement {
  const prefix = `pk-logo-${++drawn}-`;
  const build = (node: SvgNode): SVGElement => {
    const el = document.createElementNS(SVG, node.name) as SVGElement;
    for (const [name, value] of attributes(node, prefix)) el.setAttribute(name, value);
    for (const child of node.children) el.append(build(child));
    return el;
  };
  return build(logo.root);
}

/** The same drawing as a standalone file, with the ink the bar would give `currentColor`. */
function svgFile(logo: TenantLogo & { kind: "svg" }, ink: string, width: number, height: number): string {
  const quote = (v: string) => v.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
  const write = (node: SvgNode, extra = ""): string =>
    `<${node.name}${extra}${attributes(node, "")
      .map(([name, value]) => ` ${name}="${quote(value)}"`)
      .join("")}>${node.children.map((c) => write(c)).join("")}</${node.name}>`;
  const color = logo.root.attrs.color ? "" : ` color="${ink}"`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(write(logo.root, ` xmlns="${SVG}" width="${width}" height="${height}"${color}`))}`;
}

const HEX = (r: number, g: number, b: number) => `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;

export function isDark(colour: [number, number, number]): boolean {
  return luminance(HEX(...colour)) < DARK_BELOW;
}

/**
 * Whether a drawn logo reads on a bar. Every visible pixel is laid over the bar's colour and
 * counts as readable at 3:1 or more, the floor for graphics in WCAG 2.2 (1.4.11). The logo
 * reads when the readable pixels reach across at least 60% of its width and 50% of its
 * height. That refuses a white wordmark beside a coloured symbol on a white bar, and still
 * takes dark lettering on a plate of the bar's own colour. `pixels` is RGBA.
 */
export function logoReads(pixels: Uint8ClampedArray, width: number, height: number, bar: [number, number, number]): boolean {
  const barHex = HEX(...bar);
  const seen = new Map<number, boolean>();
  const all = { l: width, r: -1, t: height, b: -1 };
  const good = { ...all };
  const grow = (box: typeof all, x: number, y: number) => {
    box.l = Math.min(box.l, x);
    box.r = Math.max(box.r, x);
    box.t = Math.min(box.t, y);
    box.b = Math.max(box.b, y);
  };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const alpha = pixels[i + 3]! / 255;
      if (alpha < 0.5) continue;
      grow(all, x, y);
      const mix = (c: 0 | 1 | 2) => Math.round(pixels[i + c]! * alpha + bar[c] * (1 - alpha));
      const [r, g, b] = [mix(0), mix(1), mix(2)];
      const key = (r << 16) | (g << 8) | b;
      let reads = seen.get(key);
      if (reads === undefined) seen.set(key, (reads = contrast(HEX(r, g, b), barHex) >= 3));
      if (reads) grow(good, x, y);
    }
  }
  if (all.r < 0 || good.r < 0) return false;
  return (good.r - good.l + 1) / (all.r - all.l + 1) >= 0.6 && (good.b - good.t + 1) / (all.b - all.t + 1) >= 0.5;
}

/** Draws the logo off screen in the bar's ink and asks `logoReads`. Any failure is a no. */
export async function readsOnBar(logo: TenantLogo, bar: [number, number, number], ink: [number, number, number]): Promise<boolean> {
  try {
    const height = 48;
    const width = Math.max(1, Math.min(1024, Math.round(height * logo.ratio)));
    const image = new Image();
    const ready = new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("image"));
    });
    image.src = logo.kind === "svg" ? svgFile(logo, HEX(...ink), width, height) : logo.src;
    await ready;
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const paper = canvas.getContext("2d", { willReadFrequently: true });
    if (!paper) return false;
    paper.drawImage(image, 0, 0, width, height);
    return logoReads(paper.getImageData(0, 0, width, height).data, width, height, bar);
  } catch {
    return false;
  }
}
