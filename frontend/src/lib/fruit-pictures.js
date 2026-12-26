// @ts-check

/**
 * The image file that draws a fruit type, in `assets/fruit/`: the type's name in lower case with
 * spaces as hyphens. Null for a name that is not plain words, so a name can never point outside
 * that folder.
 * @param {string} name
 * @returns {string | null}
 */
export function fruitPictureFile(name) {
  return /^[A-Za-z]+( [A-Za-z]+)*$/.test(name) ? `${name.toLowerCase().replaceAll(" ", "-")}.svg` : null;
}
