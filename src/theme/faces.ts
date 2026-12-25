/** The faces of the theme now applied. The next applyTheme takes them out. */

const faces = new Set<FontFace>();
let current = 0;

/** Which applied theme this is: a slow file of an earlier theme must not land on a later one. */
export function themeTurn(): number {
  return current;
}

export function dropFaces(): void {
  current++;
  for (const face of faces) document.fonts.delete(face);
  faces.clear();
}

export function keepFace(face: FontFace): void {
  document.fonts.add(face);
  faces.add(face);
}
