// @ts-check
/**
 * Splits a new list of fruit ids against the ones already drawn, so the renderer creates a sprite
 * once per fruit and destroys it once, instead of rebuilding every sprite every frame.
 * @param {Iterable<string>} drawnIds @param {Iterable<string>} currentIds
 */
export function reconcileIds(drawnIds, currentIds) {
  const drawn = new Set(drawnIds);
  const current = new Set(currentIds);
  return {
    added: [...current].filter((id) => !drawn.has(id)),
    kept: [...current].filter((id) => drawn.has(id)),
    removed: [...drawn].filter((id) => !current.has(id)),
  };
}
