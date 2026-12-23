type Snapshot =
  | { status: 'ready'; value: unknown; bytes: number }
  | { status: 'over-budget'; bytes: number }
  | { status: 'invalid' };

// Role artifacts have shallow records and arrays of records. This also bounds recursion
// before schema validation for otherwise invalid input.
const maxDepth = 16;
const invalid = new Error('invalid JSON data');
const overBudget = new Error('JSON byte budget exceeded');

/**
 * Snapshot trusted adapter data without applying getters, toJSON, or JSON's silent
 * coercions. Admission is a wire-size limit, not process memory isolation.
 */
export function snapshotProviderJson(input: unknown, limit: number): Snapshot {
  const parts: string[] = [];
  const ancestors = new Set<object>();
  let bytes = 0;
  const append = (part: string) => {
    const next = bytes + Buffer.byteLength(part, 'utf8');
    if (next > limit) throw overBudget;
    bytes = next;
    parts.push(part);
  };
  const appendString = (value: string) => {
    // JSON retains at least one byte per UTF-16 code unit, plus two quotes.
    if (value.length + 2 > limit - bytes) throw overBudget;
    append(JSON.stringify(value));
  };
  const field = (object: object, key: string): unknown => {
    const property = Object.getOwnPropertyDescriptor(object, key);
    if (!property?.enumerable || !Object.hasOwn(property, 'value')) throw invalid;
    return property.value;
  };
  const write = (value: unknown, depth: number) => {
    if (depth > maxDepth) throw invalid;
    if (value === null || typeof value === 'boolean') return append(JSON.stringify(value));
    if (typeof value === 'number' && Number.isFinite(value)) return append(JSON.stringify(value));
    if (typeof value === 'string') return appendString(value);
    if (typeof value !== 'object' || ancestors.has(value)) throw invalid;

    const prototype: unknown = Object.getPrototypeOf(value);
    ancestors.add(value);
    if (Array.isArray(value)) {
      if (prototype !== Array.prototype) throw invalid;
      const length: unknown = Object.getOwnPropertyDescriptor(value, 'length')?.value;
      if (typeof length !== 'number' || !Number.isSafeInteger(length) || length < 0) throw invalid;
      if (Math.max(2, length * 2 + 1) > limit - bytes) throw overBudget;
      if (Reflect.ownKeys(value).length !== length + 1) throw invalid;
      append('[');
      for (let index = 0; index < length; index += 1) {
        if (index > 0) append(',');
        write(field(value, String(index)), depth + 1);
      }
      append(']');
    } else {
      if (prototype !== Object.prototype && prototype !== null) throw invalid;
      append('{');
      let first = true;
      for (const key of Reflect.ownKeys(value)) {
        if (typeof key !== 'string') throw invalid;
        if (!first) append(',');
        first = false;
        appendString(key);
        append(':');
        write(field(value, key), depth + 1);
      }
      append('}');
    }
    ancestors.delete(value);
  };
  try {
    write(input, 0);
    const value: unknown = JSON.parse(parts.join(''));
    return { status: 'ready', value, bytes };
  } catch (error: unknown) {
    // A rejected payload is accounted only up to proof of excess, not serialized in full.
    return error === overBudget
      ? { status: 'over-budget', bytes: limit + 1 }
      : { status: 'invalid' };
  }
}
