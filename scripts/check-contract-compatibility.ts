import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { fileURLToPath } from 'node:url';

type JsonObject = Record<string, unknown>;
type Primitive = string | number | boolean | null;
type Kind = 'object' | 'array' | 'string' | 'number' | 'integer' | 'boolean' | 'null';
type Schema = {
  type: Kind;
  enumValues?: Primitive[];
  format?: string;
  lower?: number;
  upper?: number;
  properties: Map<string, Schema>;
  required: Set<string>;
  open: boolean;
  items?: Schema;
};
type Media = Map<string, Schema>;
type Input = { required: boolean; schema: Schema };
type Body = { required: boolean; media: Media };
type Operation = {
  parameters: Map<string, Input>;
  body?: Body;
  responses: Map<string, Media>;
  security: unknown;
  operationId?: string;
};
type Contract = { operations: Map<string, Operation>; securitySchemes: JsonObject };

export type CompatibilityIssue = Readonly<{
  kind: 'breaking' | 'review' | 'invalid';
  location: string;
  message: string;
}>;

class ContractError extends Error {
  constructor(readonly issue: CompatibilityIssue) {
    super(issue.message);
  }
}

function fail(location: string, message: string, kind: 'invalid' | 'review' = 'invalid'): never {
  throw new ContractError({ kind, location, message });
}
function isObject(value: unknown): value is JsonObject {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function object(value: unknown, location: string): JsonObject {
  if (!isObject(value)) fail(location, 'Expected an object');
  return value;
}
function string(value: unknown, location: string): string {
  if (typeof value !== 'string' || value.trim() === '')
    fail(location, 'Expected a nonempty string');
  return value;
}
function bool(value: unknown, location: string): boolean {
  if (value === undefined) return false;
  if (typeof value !== 'boolean') fail(location, 'Expected a boolean');
  return value;
}
function numeric(value: unknown, location: string): number | undefined {
  if (value === undefined) return;
  if (typeof value !== 'number' || !Number.isFinite(value))
    fail(location, 'Expected a finite number');
  return value;
}
function stringList(value: unknown, location: string): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) fail(location, 'Expected an array');
  const entries: unknown[] = value;
  const strings = entries.map((entry) => string(entry, location));
  if (strings.length !== new Set(strings).size) fail(location, 'Duplicate entries');
  return strings;
}

const annotationKeys = ['description', 'summary', 'title', 'example', 'examples', 'deprecated'];
function known(node: JsonObject, allowed: string[], location: string): void {
  for (const key of Object.keys(node)) {
    if (!allowed.includes(key) && !annotationKeys.includes(key) && !key.startsWith('x-')) {
      fail(location, `Unsupported keyword or field: ${key}; review manually`, 'review');
    }
  }
}

function follow(
  value: unknown,
  root: JsonObject,
  location: string,
  stack: ReadonlySet<string> = new Set(),
): { node: JsonObject; stack: ReadonlySet<string> } {
  const node = object(value, location);
  if (!Object.hasOwn(node, '$ref')) return { node, stack };
  const ref = string(node.$ref, location);
  known(node, ['$ref'], location);
  if (!ref.startsWith('#/'))
    fail(location, 'Only local JSON Pointer references are supported', 'review');

  let pointer: string;
  try {
    pointer = decodeURIComponent(ref.slice(1));
  } catch {
    fail(location, 'Malformed reference URI fragment');
  }
  if (/~(?![01])/u.test(pointer)) fail(location, 'Malformed JSON Pointer escape');
  if (stack.has(pointer)) fail(location, 'Recursive references require manual review', 'review');
  let target: unknown = root;
  for (const raw of pointer.slice(1).split('/')) {
    const key = raw.replaceAll('~1', '/').replaceAll('~0', '~');
    if (!isObject(target) || !Object.hasOwn(target, key)) {
      fail(location, `Unresolved local reference: ${ref}`);
    }
    target = target[key];
  }
  return follow(target, root, location, new Set([...stack, pointer]));
}

function kind(value: unknown, location: string): Kind {
  switch (value) {
    case 'object':
    case 'array':
    case 'string':
    case 'number':
    case 'integer':
    case 'boolean':
    case 'null':
      return value;
    default:
      fail(location, 'Schema requires an explicit supported single type', 'review');
  }
}

function subsetEnum(value: unknown, type: Kind, location: string): Primitive[] | undefined {
  if (value === undefined) return;
  if (!Array.isArray(value) || value.length === 0) fail(location, 'Expected a nonempty enum array');
  const values: unknown[] = value;
  const entries = values.map((entry) => {
    if (
      typeof entry === 'number' &&
      Number.isFinite(entry) &&
      (type === 'number' || (type === 'integer' && Number.isInteger(entry)))
    )
      return entry;
    if (typeof entry === 'string' && type === 'string') return entry;
    if (typeof entry === 'boolean' && type === 'boolean') return entry;
    if (entry === null && type === 'null') return entry;
    fail(location, 'Only type-compatible primitive enum values are supported');
  });
  if (new Set(entries).size !== entries.length) fail(location, 'Duplicate enum values');
  return entries;
}

function schema(
  value: unknown,
  root: JsonObject,
  location: string,
  refs?: ReadonlySet<string>,
): Schema {
  const { node, stack } = follow(value, root, location, refs);
  const type = kind(node.type, location);
  const specific = {
    object: ['properties', 'required', 'additionalProperties'],
    array: ['items', 'minItems', 'maxItems'],
    string: ['format', 'minLength', 'maxLength'],
    number: ['minimum', 'maximum'],
    integer: ['minimum', 'maximum'],
    boolean: [],
    null: [],
  };
  known(node, ['type', 'enum', ...specific[type]], location);
  const enumValues = subsetEnum(node.enum, type, location);
  const format = node.format === undefined ? undefined : string(node.format, location);
  const [lo, hi] =
    type === 'array'
      ? ['minItems', 'maxItems']
      : type === 'string'
        ? ['minLength', 'maxLength']
        : ['minimum', 'maximum'];
  const lower = numeric(node[lo ?? 'minimum'], location);
  const upper = numeric(node[hi ?? 'maximum'], location);
  if (
    (lower !== undefined && upper !== undefined && lower > upper) ||
    ((type === 'array' || type === 'string') &&
      [lower, upper].some(
        (bound) => bound !== undefined && (!Number.isInteger(bound) || bound < 0),
      ))
  )
    fail(location, 'Invalid schema bounds');

  if (node.additionalProperties !== undefined && typeof node.additionalProperties !== 'boolean') {
    fail(location, 'Schema-valued additionalProperties requires manual review', 'review');
  }
  const properties = new Map<string, Schema>();
  const required = new Set(stringList(node.required, location));
  for (const [name, child] of Object.entries(
    object(node.properties === undefined ? {} : node.properties, location),
  )) {
    properties.set(name, schema(child, root, `${location}.${name}`, stack));
  }
  for (const name of required) {
    if (!properties.has(name)) fail(location, `Required field ${name} has no property schema`);
  }
  const items = type === 'array' ? schema(node.items, root, `${location}[]`, stack) : undefined;
  return {
    type,
    properties,
    required,
    open: node.additionalProperties !== false,
    ...(enumValues === undefined ? {} : { enumValues }),
    ...(format === undefined ? {} : { format }),
    ...(lower === undefined ? {} : { lower }),
    ...(upper === undefined ? {} : { upper }),
    ...(items === undefined ? {} : { items }),
  };
}

function media(value: unknown, root: JsonObject, location: string): Media {
  if (value === undefined) return new Map();
  const entries = new Map<string, Schema>();
  for (const [key, child] of Object.entries(object(value, location))) {
    if (!/^[^/\s]+\/[^/\s]+$/u.test(key)) fail(location, 'Invalid media type');
    const at = `${location} ${key}`;
    const node = object(child, at);
    known(node, ['schema'], at);
    entries.set(key, schema(node.schema, root, at));
  }
  if (entries.size === 0) fail(location, 'Content map must not be empty');
  return entries;
}

function parameters(value: unknown, root: JsonObject, location: string): Map<string, Input> {
  if (value === undefined) return new Map();
  if (!Array.isArray(value)) fail(location, 'Expected parameters to be an array');
  const entries: unknown[] = value;
  const result = new Map<string, Input>();
  for (const entry of entries) {
    const { node } = follow(entry, root, location);
    known(node, ['name', 'in', 'required', 'schema'], location);
    const name = string(node.name, location);
    const place = string(node.in, location);
    if (!['path', 'header', 'query', 'cookie'].includes(place))
      fail(location, 'Invalid parameter location');
    const key = `${place} ${place === 'header' ? name.toLowerCase() : name}`;
    if (result.has(key)) fail(location, `Duplicate parameter: ${key}`);
    const required = bool(node.required, location);
    if (place === 'path' && !required) fail(location, 'Path parameters must be required');
    result.set(key, { required, schema: schema(node.schema, root, `${location} ${key}`) });
  }
  return result;
}

function body(raw: unknown, root: JsonObject, location: string): Body {
  const node = follow(raw, root, location).node;
  known(node, ['content', 'required'], location);
  const entries = media(node.content, root, location);
  if (entries.size === 0) fail(location, 'Request body must declare content');
  return { required: bool(node.required, location), media: entries };
}

function response(raw: unknown, root: JsonObject, location: string): Media {
  const node = follow(raw, root, location).node;
  known(node, ['content'], location);
  string(node.description, `${location} description`);
  return media(node.content, root, location);
}

function security(value: unknown, schemes: JsonObject, location: string): unknown {
  if (value === undefined) return [];
  if (!Array.isArray(value)) fail(location, 'Security requirements must be an array');
  const entries: unknown[] = value;
  for (const entry of entries) {
    for (const [name, scopes] of Object.entries(object(entry, location))) {
      if (!Object.hasOwn(schemes, name)) fail(location, `Unknown security scheme: ${name}`);
      if (!Array.isArray(scopes)) fail(location, 'Security scopes must be an array');
      stringList(scopes, location);
    }
  }
  return value;
}

function componentName(name: string, location: string): void {
  if (!/^[A-Za-z0-9._-]+$/u.test(name)) fail(location, 'Invalid OpenAPI component name');
}

function parse(value: unknown, version: string): Contract {
  const root = object(value, version);
  if (!/^3\.1\.\d+$/u.test(string(root.openapi, version))) {
    fail(version, 'Only OpenAPI 3.1 JSON is supported', 'review');
  }
  known(
    root,
    ['openapi', 'info', 'paths', 'components', 'security', 'tags', 'externalDocs'],
    version,
  );
  const info = object(root.info, `${version} info`);
  string(info.title, `${version} info.title`);
  string(info.version, `${version} info.version`);
  const components = object(
    root.components === undefined ? {} : root.components,
    `${version} components`,
  );
  known(
    components,
    ['securitySchemes', 'schemas', 'requestBodies', 'parameters', 'responses'],
    version,
  );
  const rawSchemes = object(
    components.securitySchemes === undefined ? {} : components.securitySchemes,
    `${version} securitySchemes`,
  );
  const schemes: JsonObject = Object.fromEntries(
    Object.entries(rawSchemes).map(([name, raw]) => {
      const location = `${version} security scheme ${name}`;
      componentName(name, location);
      const node = follow(raw, root, location).node;
      known(node, ['type', 'scheme', 'bearerFormat'], location);
      if (string(node.type, location) !== 'http' || string(node.scheme, location) !== 'bearer') {
        fail(location, 'Unsupported security scheme; review manually', 'review');
      }
      return [name, node.bearerFormat === undefined ? null : string(node.bearerFormat, location)];
    }),
  );
  const globalSecurity = security(root.security, schemes, version);
  const validateComponent = {
    schemas: schema,
    requestBodies: body,
    parameters: (value: unknown, doc: JsonObject, location: string) =>
      parameters([value], doc, location),
    responses: response,
  };
  for (const [collection, validate] of Object.entries(validateComponent)) {
    const values = components[collection];
    if (values === undefined) continue;
    for (const [name, child] of Object.entries(object(values, `${version} ${collection}`))) {
      const location = `${version} ${collection} ${name}`;
      componentName(name, location);
      validate(child, root, location);
    }
  }

  const operations = new Map<string, Operation>();
  const operationIds = new Set<string>();
  for (const [path, pathValue] of Object.entries(object(root.paths, `${version} paths`))) {
    if (path.startsWith('x-')) continue;
    if (!path.startsWith('/')) fail(version, `Invalid path template: ${path}`);
    const methods = ['get', 'post', 'put', 'patch', 'delete', 'head', 'options', 'trace'];
    const item = follow(pathValue, root, path).node;
    known(item, [...methods, 'parameters'], `${version} ${path}`);
    const inherited = parameters(item.parameters, root, `${version} ${path}`);
    for (const method of methods) {
      if (!Object.hasOwn(item, method)) continue;
      const key = `${method.toUpperCase()} ${path}`;
      const at = `${version} ${key}`;
      const node = object(item[method], at);
      known(
        node,
        [
          'operationId',
          'parameters',
          'responses',
          'requestBody',
          'security',
          'tags',
          'externalDocs',
        ],
        at,
      );
      const params = new Map([...inherited, ...parameters(node.parameters, root, at)]);
      const templateNames = new Set(
        Array.from(path.matchAll(/\{([^{}]+)\}/gu), (match) => match[1]),
      );
      for (const name of templateNames) {
        if (!params.has(`path ${name}`)) fail(at, `Missing template parameter ${name}`);
      }
      for (const name of params.keys()) {
        if (name.startsWith('path ') && !templateNames.has(name.slice(5))) {
          fail(at, `Parameter ${name} not present in path template`);
        }
      }
      const requestBody = Object.hasOwn(node, 'requestBody')
        ? body(node.requestBody, root, `${at} request`)
        : undefined;
      const responses = new Map<string, Media>();
      for (const [code, raw] of Object.entries(object(node.responses, at))) {
        if (code.startsWith('x-')) continue;
        if (!/^(default|[1-5](?:\d{2}|XX))$/u.test(code)) fail(at, 'Invalid response status');
        responses.set(code, response(raw, root, `${at} response ${code}`));
      }
      if (responses.size === 0) fail(at, 'Expected at least one response');
      const operationId = node.operationId === undefined ? undefined : string(node.operationId, at);
      if (operationId !== undefined) {
        if (operationIds.has(operationId)) fail(at, 'Duplicate operation ID');
        operationIds.add(operationId);
      }
      operations.set(key, {
        parameters: params,
        responses,
        security:
          node.security === undefined ? globalSecurity : security(node.security, schemes, at),
        ...(requestBody === undefined ? {} : { body: requestBody }),
        ...(operationId === undefined ? {} : { operationId }),
      });
    }
  }
  if (operations.size === 0) fail(version, 'Expected at least one operation');
  return { operations, securitySchemes: schemes };
}

type Direction = 'request' | 'response';
type Report = (location: string, message: string, kind?: 'breaking' | 'review') => void;

function compareSchemas(
  previous: Schema,
  candidate: Schema,
  direction: Direction,
  location: string,
  report: Report,
): void {
  // Old requests must remain acceptable; new responses must remain readable by old clients.
  const [narrow, wide] = direction === 'request' ? [previous, candidate] : [candidate, previous];
  if (narrow.type !== wide.type && !(narrow.type === 'integer' && wide.type === 'number')) {
    report(location, `Incompatible ${direction} type: ${previous.type} → ${candidate.type}`);
    return;
  }
  if (
    wide.enumValues &&
    (!narrow.enumValues || narrow.enumValues.some((entry) => !wide.enumValues?.includes(entry)))
  ) {
    report(location, `Incompatible ${direction} enum values`);
  }
  if (wide.format && narrow.format !== wide.format) {
    report(
      location,
      `Incompatible ${direction} format: ${previous.format ?? '(none)'} → ${candidate.format ?? '(none)'}`,
    );
  }
  if (
    (wide.lower !== undefined && (narrow.lower === undefined || narrow.lower < wide.lower)) ||
    (wide.upper !== undefined && (narrow.upper === undefined || narrow.upper > wide.upper))
  ) {
    report(location, `Incompatible ${direction} bounds`);
  }

  for (const name of wide.required) {
    if (!narrow.required.has(name)) {
      report(
        `${location}.${name}`,
        direction === 'request'
          ? 'Request property became required'
          : 'Required response property is no longer guaranteed',
      );
    }
  }
  if (narrow.open && !wide.open) {
    report(location, `Incompatible ${direction} additionalProperties policy`);
  }
  for (const [name, child] of narrow.properties) {
    const other = wide.properties.get(name);
    if (other === undefined) {
      if (!wide.open) {
        report(
          `${location}.${name}`,
          `Property is not accepted by the ${direction === 'request' ? 'new request' : 'old response'} schema`,
        );
      }
      continue;
    }
    if (direction === 'request')
      compareSchemas(child, other, direction, `${location}.${name}`, report);
    else compareSchemas(other, child, direction, `${location}.${name}`, report);
  }
  for (const name of wide.properties.keys()) {
    if (!narrow.properties.has(name) && narrow.open) {
      report(
        `${location}.${name}`,
        `Previously unconstrained ${direction} property may violate the declared schema`,
        'review',
      );
    } else if (
      direction === 'response' &&
      !candidate.properties.has(name) &&
      !previous.required.has(name)
    ) {
      report(
        `${location}.${name}`,
        'Optional response property removed; check consumers',
        'review',
      );
    }
  }
  if (previous.items && candidate.items) {
    compareSchemas(previous.items, candidate.items, direction, `${location}[]`, report);
  }
}

function compareMedia(
  previous: Media,
  candidate: Media,
  direction: Direction,
  location: string,
  report: Report,
): void {
  for (const [name, schema] of previous) {
    const next = candidate.get(name);
    if (!next) report(`${location} ${name}`, `${direction} media type removed`);
    else compareSchemas(schema, next, direction, `${location} ${name}`, report);
  }
  if (direction === 'response') {
    for (const name of candidate.keys()) {
      if (!previous.has(name))
        report(
          `${location} ${name}`,
          'Response media type added; review content negotiation',
          'review',
        );
    }
  }
}

export function compareContracts(previous: unknown, candidate: unknown): CompatibilityIssue[] {
  const issues: CompatibilityIssue[] = [];
  const report: Report = (location, message, kind = 'breaking') => {
    issues.push({ kind, location, message });
  };

  function checked(value: unknown, label: string): Contract | undefined {
    try {
      return parse(value, label);
    } catch (error) {
      if (!(error instanceof ContractError)) throw error;
      issues.push(error.issue);
      return undefined;
    }
  }

  const before = checked(previous, 'baseline');
  const after = checked(candidate, 'candidate');
  if (!before || !after) return issues;

  for (const [name, scheme] of Object.entries(before.securitySchemes)) {
    const next = after.securitySchemes[name];
    if (!isDeepStrictEqual(scheme, next)) {
      report(`security scheme ${name}`, 'Security scheme changed or was removed', 'review');
    }
  }

  for (const [name, operation] of before.operations) {
    const next = after.operations.get(name);
    if (!next) {
      report(name, 'Operation or path removed');
      continue;
    }
    if (operation.operationId !== next.operationId) {
      report(name, 'Operation ID changed; review generated clients', 'review');
    }
    if (!isDeepStrictEqual(operation.security, next.security)) {
      report(name, 'Security requirements changed; review authorization compatibility', 'review');
    }
    for (const [key, parameter] of operation.parameters) {
      const nextParameter = next.parameters.get(key);
      if (!nextParameter) {
        report(`${name} parameter ${key}`, 'Request parameter removed');
      } else {
        compareSchemas(
          parameter.schema,
          nextParameter.schema,
          'request',
          `${name} parameter ${key}`,
          report,
        );
      }
    }
    for (const [key, parameter] of next.parameters) {
      if (parameter.required && !operation.parameters.get(key)?.required) {
        report(`${name} parameter ${key}`, 'Request parameter became required');
      }
    }
    if (next.body?.required && !operation.body?.required) {
      report(`${name} request`, 'Request body became required');
    }
    if (operation.body && !next.body) {
      report(`${name} request`, 'Request body removed');
    } else if (operation.body && next.body) {
      compareMedia(operation.body.media, next.body.media, 'request', `${name} request`, report);
    }
    for (const [status, response] of operation.responses) {
      const nextResponse = next.responses.get(status);
      if (!nextResponse) report(`${name} response ${status}`, 'Documented response status removed');
      else compareMedia(response, nextResponse, 'response', `${name} response ${status}`, report);
    }
    for (const status of next.responses.keys()) {
      if (!operation.responses.has(status)) {
        report(
          `${name} response ${status}`,
          'Response status added; review client handling',
          'review',
        );
      }
    }
  }
  return issues.sort((a, b) => (a.location < b.location ? -1 : a.location > b.location ? 1 : 0));
}

async function main(args: string[]): Promise<void> {
  const [baseline, candidate] = args;
  if (!baseline || !candidate || args.length !== 2) {
    console.error(
      'Usage: node --import tsx scripts/check-contract-compatibility.ts <baseline.json> <candidate.json>',
    );
    process.exitCode = 2;
    return;
  }
  let previous: unknown;
  let next: unknown;
  try {
    previous = JSON.parse(await readFile(baseline, 'utf8'));
    next = JSON.parse(await readFile(candidate, 'utf8'));
  } catch {
    console.error('INVALID: Both contracts must be readable JSON files');
    process.exitCode = 2;
    return;
  }
  const issues = compareContracts(previous, next);
  for (const issue of issues) {
    console.error(`${issue.kind.toUpperCase()} ${issue.location}: ${issue.message}`);
  }
  if (issues.length === 0) {
    console.log('No breaking changes found in the supported OpenAPI contract subset');
  } else {
    process.exitCode = issues.some(({ kind }) => kind === 'invalid') ? 2 : 1;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main(process.argv.slice(2));
}
