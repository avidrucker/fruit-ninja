// @ts-check
/** @typedef {Pick<Storage, 'getItem' | 'setItem'>} KeyValueStore */
const KEY = "fruitNinja.sound";

/** Sound is off until the player turns it on; the choice is remembered per browser. @param {KeyValueStore} store */
export function soundPreference(store) {
  return {
    on: () => store.getItem(KEY) === "on",
    /** @returns {boolean} the new setting */
    toggle() {
      const next = store.getItem(KEY) !== "on";
      store.setItem(KEY, next ? "on" : "off");
      return next;
    },
  };
}
