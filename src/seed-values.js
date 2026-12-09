export const seedRange = Object.freeze({ min: 0, max: 999999 });

// Permanent public IDs. Keep the original string as the generator key for
// these IDs so presets retain the compositions reviewed under their names.
export const namedSeedValues = Object.freeze({
  lintel: 100001, threshold: 100002, alcove: 100003, abutment: 100004,
  partition: 100005, sill: 100006, jamb: 100007, pier: 100008,
  return: 100009, bay: 100010, setback: 100011, recess: 100012,
});
const namesByValue = new Map(Object.entries(namedSeedValues).map(([name, value]) => [value, name]));

export function parseSeedValue(input) {
  if (typeof input === "string" && /^\d+$/.test(input.trim())) input = Number(input.trim());
  return Number.isSafeInteger(input) && input >= seedRange.min && input <= seedRange.max ? input : null;
}

export function resolveSeed(input) {
  const value = Object.hasOwn(namedSeedValues, input) ? namedSeedValues[input] : parseSeedValue(input);
  if (value !== null) {
    const name = namesByValue.get(value) ?? null;
    return { value, name, key: name ?? String(value) };
  }
  if (typeof input === "string" && /^wall-[a-z0-9]{1,7}-[a-z0-9]{1,7}$/.test(input)) {
    return { value: null, name: null, key: input };
  }
  return null;
}

export function randomIndex(length) {
  const limit = Math.floor(0x100000000 / length) * length;
  const sample = new Uint32Array(1);
  do crypto.getRandomValues(sample); while (sample[0] >= limit);
  return sample[0] % length;
}

export function randomSeedValue(current) {
  let value;
  do value = seedRange.min + randomIndex(seedRange.max - seedRange.min + 1);
  while (value === current || namesByValue.has(value));
  return value;
}
