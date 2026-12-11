const methods = ['GET', 'POST', 'PATCH', 'DELETE'] as const;
export type EndpointMethod = (typeof methods)[number];

const requestBrand = Symbol('endpoint request');
type RequestOptions = Readonly<{ data?: unknown; idempotencyKey?: string }>;

export type RequestSpec = Readonly<
  RequestOptions & {
    [requestBrand]: true;
    method: EndpointMethod;
    route: string;
    path: string;
  }
>;

type ParameterNames<Route extends string> = Route extends `${infer Head}/${infer Tail}`
  ? ParameterNames<Head> | ParameterNames<Tail>
  : Route extends `:${infer Name}`
    ? Name
    : never;

type ParametersFor<Route extends string> = [ParameterNames<Route>] extends [never]
  ? Record<string, never>
  : Readonly<Record<ParameterNames<Route>, string>>;

type Endpoint<Method extends EndpointMethod, Route extends string> = Readonly<{
  method: Method;
  route: Route;
  request(parameters: ParametersFor<Route>, options?: RequestOptions): RequestSpec;
}>;

const authorizedRequests = new WeakSet<RequestSpec>();
const identifier = /^[A-Za-z0-9_-]{1,128}$/u;
const routePart = /^(?:[a-z0-9_-]{1,32}|:[a-z][a-zA-Z0-9]{0,31})$/u;

/** Verify provenance before using method, path or route telemetry. Copies are not authorized. */
export function isEndpointRequest(request: RequestSpec): boolean {
  return authorizedRequests.has(request);
}

/**
 * Compile a static, reviewed domain route. Only whole segments may be parameters.
 * Route templates are diagnostic labels: never construct them from input or secrets.
 */
export function defineEndpoint<Method extends EndpointMethod, Route extends `/${string}`>(
  method: Method,
  route: Route,
): Endpoint<Method, Route> {
  const segments = route.slice(1).split('/');
  if (
    !methods.some((allowed) => allowed === method) ||
    !route.startsWith('/') ||
    segments.length > 8 ||
    segments.some((segment) => !routePart.test(segment))
  ) {
    throw new Error('Invalid static same-origin API endpoint definition');
  }
  const names = segments.filter((segment) => segment.startsWith(':')).map((part) => part.slice(1));
  if (new Set(names).size !== names.length) {
    throw new Error('Duplicate API endpoint parameter name');
  }

  return Object.freeze({
    method,
    route,
    request(parameters: ParametersFor<Route>, options: RequestOptions = {}): RequestSpec {
      const keys = Object.keys(parameters);
      if (keys.length !== names.length || names.some((name) => !Object.hasOwn(parameters, name))) {
        throw new Error('API endpoint parameters do not match the route');
      }
      const values: Readonly<Record<string, unknown>> = parameters;
      const parts = segments.map((part) => {
        if (!part.startsWith(':')) return part;
        const value = values[part.slice(1)];
        if (typeof value !== 'string' || !identifier.test(value)) {
          throw new Error('Invalid resource identifier');
        }
        return value;
      });
      const spec = Object.freeze<RequestSpec>({
        [requestBrand]: true,
        method,
        route,
        path: `/${parts.join('/')}`,
        ...(options.data === undefined ? {} : { data: options.data }),
        ...(options.idempotencyKey === undefined ? {} : { idempotencyKey: options.idempotencyKey }),
      });
      authorizedRequests.add(spec);
      return spec;
    },
  });
}
