/**
 * Invented tenants with a whole theme each, for any shell's tests (Node only).
 *
 * `acme` is light, square and has a drawn logo; `borealis` is dark, round and has a PNG
 * logo; `cinder` is dark, uses one colour as both primary and accent, and has no logo;
 * `plain` has no theme. Nothing here belongs to anyone: the names, colours and
 * drawings are made up, and the fonts are blocks drawn for this file.
 */

import { createHash } from "node:crypto";
import { crc32, deflateSync } from "node:zlib";

export interface FakeTenant {
  /** The tenant's theme file, in the shape of a compiled portal_theme.json. */
  theme?: Record<string, unknown>;
  /** The files the tenant holds, by the SHA-256 of their bytes. */
  files?: Record<string, Uint8Array>;
}

/** The handle a theme names a file by. */
export function handleFor(bytes: Uint8Array, format: string): { sha256: string; format: string } {
  return { sha256: createHash("sha256").update(bytes).digest("hex"), format };
}

/** A `files` map of these bytes, each under its own hash. */
export function filesOf(...files: Uint8Array[]): Record<string, Uint8Array> {
  return Object.fromEntries(files.map((bytes) => [handleFor(bytes, "").sha256, bytes]));
}

/** A PNG of the given size; `pixel` gives each pixel's RGBA. */
export function pngOf(width: number, height: number, pixel: (x: number, y: number) => [number, number, number, number]): Uint8Array {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) raw.set(pixel(x, y), y * (width * 4 + 1) + 1 + x * 4);
  const chunk = (name: string, data: Uint8Array) => {
    const body = Buffer.concat([Buffer.from(name, "latin1"), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    out.set(body, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head.set([8, 6, 0, 0, 0], 8);
  const parts = [Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", head), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))];
  return new Uint8Array(Buffer.concat(parts));
}

const text = (svg: string) => new TextEncoder().encode(svg);
const font = (base64: string) => new Uint8Array(Buffer.from(base64, "base64"));

/** Every letter is a block 1 em wide, so a line of text shows by its width that this face drew it. */
export const WIDE_WOFF2 = font(
  "d09GMgABAAAAAAFAAAoAAAAAA0wAAAD3AAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAABmAAgXoKHDgBNgIkAwgLCAAEIAVyBygbrQIAHoexMzo51K1jqycp46H/e/POm9m0TqEPFAxtoXRtuGQ5EQrneLg0j2hpIOGvm1NTsnWboQmOM3j6fetvnDA4SE9PiygQbwsqtAA0jqwtCgO8qFxv2J41eUT5vLgo8y82UEQJnDRD5ya7HrLzBgDoQENiSwpsKT+YUUJz6fc9uvxT91IzIDSfCAlmECgMAAUganGwXsOXXoBA8Hp9fD9dHf7PZf7B+930CrUhedtekBoIZqF/HTBcIQAAkX9gKJBKgAYAgLIrQFhGgGbWshQ1L2zbqkOzYueEc2bPO3XyAiuRQMOdgstnXKAGCZZnK4cJnmZ7AAA=",
);
const WIDE_TTF = font(
  "AAEAAAAKAIAAAwAgT1MvMkUCRiQAAAEoAAAAYGNtYXABsAF8AAABkAAAAPpnbHlm19Ev/AAAApQAAAAaaGVhZCZrApwAAACsAAAANmhoZWEHCgNeAAAA5AAAACRobXR4A+gAPAAAAYgAAAAIbG9jYQAAAA0AAAKMAAAACG1heHAABQAGAAABCAAAACBuYW1lHBOm7AAAArAAAABycG9zdAAIAEUAAAMkAAAAKAABAAAAAQAAzZZOm18PPPUAAwPoAAAAAOG2X4AAAAAA4bZfgAA8AAADrAK8AAAAAwACAAAAAAAAAAEAAAMg/zgAAAPoADwAPAOsAAEAAAAAAAAAAAAAAAAAAAABAAEAAAADAAQAAQAAAAAAAgAAAAAAAAAAAAAAAAAAAAAAAwPoAZAABQAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAADAAAAAAAAAAAAAAAAPz8/PwAAACAAoAMg/zgAAAMgAMgAAAAAAAAAAAAAAAAAAAAgAAAD6AAAAAAAPAAAAAIAAAADAAAAFAADAAEAAAAUAAQA5gAAAAYABAABAAIAfgCg//8AAAAgAKD//wAA/2EAAQAGAAAAAAABAAIAAgACAAIAAgACAAIAAgACAAIAAgACAAIAAgACAAIAAgACAAIAAgACAAIAAgACAAIAAgACAAIAAgACAAIAAgACAAIAAgACAAIAAgACAAIAAgACAAIAAgACAAIAAgACAAIAAgACAAIAAgACAAIAAgACAAIAAgACAAIAAgACAAIAAgACAAIAAgACAAIAAgACAAIAAgACAAIAAgACAAIAAgACAAIAAgACAAIAAgACAAIAAgACAAIAAgACAAIAAAAAAAAAAAANAAEAPAAAA6wCvAADAAAzESERPANwArz9RAAAAAAAAAQANgABAAAAAAABAA0AAAABAAAAAAACAAcADQADAAEECQABABoAFAADAAEECQACAA4ALktpdCBUZXN0IFdpZGVSZWd1bGFyAEsAaQB0ACAAVABlAHMAdAAgAFcAaQBkAGUAUgBlAGcAdQBsAGEAcgAAAAIAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAwAAAAMARQ==",
);
/** The same with blocks 0.7 em wide. */
export const NARROW_TTF = font(
  "AAEAAAAKAIAAAwAgT1MvMkUCRPgAAAEoAAAAYGNtYXABsAF8AAABkAAAAPpnbHlmcwhm0AAAApQAAAAaaGVhZCU/AdQAAACsAAAANmhoZWEF3gIyAAAA5AAAACRobXR4ArwAPAAAAYgAAAAIbG9jYQAAAA0AAAKMAAAACG1heHAABQAGAAABCAAAACBuYW1lOogF7AAAArAAAAB4cG9zdAAIAEUAAAMoAAAAKAABAAAAAQAAYUcpKV8PPPUAAwPoAAAAAOG2X4AAAAAA4bZfgAA8AAACgAH0AAAAAwACAAAAAAAAAAEAAAMg/zgAAAK8ADwAPAKAAAEAAAAAAAAAAAAAAAAAAAABAAEAAAADAAQAAQAAAAAAAgAAAAAAAAAAAAAAAAAAAAAAAwK8AZAABQAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAADAAAAAAAAAAAAAAAAPz8/PwAAACAAoAMg/zgAAAMgAMgAAAAAAAAAAAAAAAAAAAAgAAACvAAAAAAAPAAAAAIAAAADAAAAFAADAAEAAAAUAAQA5gAAAAYABAABAAIAfgCg//8AAAAgAKD//wAA/2EAAQAGAAAAAAABAAIAAgACAAIAAgACAAIAAgACAAIAAgACAAIAAgACAAIAAgACAAIAAgACAAIAAgACAAIAAgACAAIAAgACAAIAAgACAAIAAgACAAIAAgACAAIAAgACAAIAAgACAAIAAgACAAIAAgACAAIAAgACAAIAAgACAAIAAgACAAIAAgACAAIAAgACAAIAAgACAAIAAgACAAIAAgACAAIAAgACAAIAAgACAAIAAgACAAIAAgACAAIAAgACAAIAAgACAAIAAAAAAAAAAAANAAEAPAAAAoAB9AADAAAzESERPAJEAfT+DAAAAAAAAAQANgABAAAAAAABAA8AAAABAAAAAAACAAcADwADAAEECQABAB4AFgADAAEECQACAA4ANEtpdCBUZXN0IE5hcnJvd1JlZ3VsYXIASwBpAHQAIABUAGUAcwB0ACAATgBhAHIAcgBvAHcAUgBlAGcAdQBsAGEAcgACAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAMAAAADAEU=",
);

/** Drawn the way the usual tools export: a style block with classes, a gradient, a reused shape. */
const ACME_LOGO = text(
  '<?xml version="1.0" encoding="UTF-8"?><svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 120 30">' +
    "<title>Acme</title><defs><style>.a{fill:#146665;}.b{fill:url(#g);}</style>" +
    '<linearGradient id="g"><stop offset="0" style="stop-color:#146665"/><stop offset="1" style="stop-color:#0d4746"/></linearGradient>' +
    '<path id="bar" class="a" d="M0 0h20v30H0z"/></defs>' +
    '<circle class="b" cx="15" cy="15" r="15"/><use xlink:href="#bar" transform="translate(40)"/><use xlink:href="#bar" transform="translate(70)"/>' +
    '<rect x="100" width="20" height="30" fill="currentColor"/></svg>',
);
const BOREALIS_LIGHT = text('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 60 20"><rect width="60" height="20" fill="#20304a"/></svg>');
const BOREALIS_DARK = pngOf(60, 20, (x) => (x % 20 < 14 ? [238, 242, 246, 255] : [0, 0, 0, 0]));

export const TEST_TENANTS: Record<string, FakeTenant> = {
  acme: {
    theme: {
      display_name: "Acme",
      colors: { primary: "#146665", accent: "#9a4a12", ink: "#16161a", surface: "#fffdf8", muted: "#5b6472" },
      fonts: {
        heading: { family: "Acme Display", fallback: "Georgia, serif", files: [handleFor(WIDE_WOFF2, "woff2"), handleFor(WIDE_TTF, "truetype")] },
        body: { family: "Acme Text", fallback: "Arial, sans-serif" },
      },
      logo: { light: handleFor(ACME_LOGO, "svg") },
      radius: 0,
      accentDevice: "rule",
    },
    files: filesOf(WIDE_WOFF2, WIDE_TTF, ACME_LOGO),
  },
  borealis: {
    theme: {
      display_name: "Borealis",
      colors: { primary: "#8fb8ff", accent: "#f2b84b", ink: "#eef2f6", surface: "#10161d", muted: "#a9b4c0" },
      fonts: {
        heading: { family: "Borealis Head", fallback: "Verdana, sans-serif" },
        body: { family: "Borealis Text", fallback: "Verdana, sans-serif", files: [handleFor(NARROW_TTF, "truetype")] },
      },
      logo: { light: handleFor(BOREALIS_LIGHT, "svg"), dark: handleFor(BOREALIS_DARK, "png") },
      radius: 16,
      accentDevice: "bar",
    },
    files: filesOf(NARROW_TTF, BOREALIS_LIGHT, BOREALIS_DARK),
  },
  cinder: {
    theme: {
      display_name: "Cinder",
      colors: { primary: "#ffb27a", accent: "#ffb27a", ink: "#f6f0fa", surface: "#1d1030", muted: "#c3b5d0" },
      fonts: { heading: { family: "Cinder", fallback: "Georgia, serif" }, body: { family: "Cinder", fallback: "Georgia, serif" } },
      radius: 4,
      accentDevice: "rule",
    },
  },
  plain: {},
};

/** Who may sign in: one caller per tenant, and one that spans two. */
export const TEST_CALLERS: Record<string, string[]> = {
  acme: ["acme"],
  borealis: ["borealis"],
  cinder: ["cinder"],
  plain: ["plain"],
  spanning: ["acme", "borealis"],
};
