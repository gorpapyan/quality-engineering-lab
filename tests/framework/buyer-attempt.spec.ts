import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

import { expect, test } from '@playwright/test';

import ts from 'typescript';

const source = readFileSync(new URL('../../apps/api/buyer.ts', import.meta.url), 'utf8');
const servedModule = { exports: {} as { buyerScript?: () => string } };
runInNewContext(
  ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  }).outputText,
  { exports: servedModule.exports },
  { timeout: 1_000 },
);
function readServedBuyerScript(): string {
  const script = servedModule.exports.buyerScript?.();
  if (!script) throw new Error('Buyer UI script was not emitted');
  return script;
}
const script = readServedBuyerScript();

type Element = {
  value: string;
  hidden: boolean;
  disabled: boolean;
  textContent: string;
  addEventListener: (
    event: string,
    listener: (event: { preventDefault: () => void }) => void,
  ) => void;
};
type Request = { body: string; headers: Record<string, string> };

function checkout(storage: Map<string, string>, replies: Response[]) {
  const elements = new Map<string, Element>();
  const listeners = new Map<string, () => void>();
  const requests: Request[] = [];
  const element = (id: string): Element => {
    const existing = elements.get(id);
    if (existing) return existing;
    const entry: Element = {
      value: '',
      hidden: true,
      disabled: false,
      textContent: '',
      addEventListener(event, listener) {
        listeners.set(`${id}:${event}`, () => listener({ preventDefault() {} }));
      },
    };
    elements.set(id, entry);
    return entry;
  };
  // This is the trusted, checked-in synthetic app script, never model-proposed code.
  runInNewContext(
    script,
    {
      document: { getElementById: element },
      sessionStorage: {
        getItem: (key: string) => storage.get(key) ?? null,
        setItem: (key: string, value: string) => storage.set(key, value),
        removeItem: (key: string) => storage.delete(key),
      },
      crypto: { randomUUID },
      fetch: (_url: string, options: Request) => {
        requests.push(options);
        const reply = replies.shift();
        if (!reply) return Promise.reject(new Error('Unexpected request'));
        return Promise.resolve(reply);
      },
    },
    { timeout: 1_000 },
  );
  async function action(id: string, event: string): Promise<void> {
    const listener = listeners.get(`${id}:${event}`);
    if (!listener) throw new Error('Missing listener');
    listener();
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
  return { element, action, requests };
}

function rejected(status: number): Response {
  return Response.json({ message: 'Synthetic rejection' }, { status });
}

for (const status of [400, 403]) {
  test(`definitive initial ${status} clears unresolved checkout across reload`, async () => {
    const storage = new Map([['demo.buyerToken', 'synthetic']]);
    const newCheckout = checkout(storage, [rejected(status)]);
    newCheckout.element('product-id').value = 'unavailable';
    await newCheckout.action('checkout-form', 'submit');
    expect(newCheckout.requests).toHaveLength(1);
    expect(storage.has('demo.buyerAttempt')).toBe(false);
    expect(newCheckout.element('checkout-form').hidden).toBe(false);
    expect(newCheckout.element('order-error').textContent).toBe('Synthetic rejection');
    const reloaded = checkout(storage, []);
    expect(reloaded.element('checkout-form').hidden).toBe(false);
  });
}

test('unresolved attempt retains identity across reload and later rejection', async () => {
  const storage = new Map([['demo.buyerToken', 'synthetic']]);
  const initial = checkout(storage, [rejected(503)]);
  initial.element('product-id').value = 'original';
  await initial.action('checkout-form', 'submit');
  const unresolved = storage.get('demo.buyerAttempt');
  expect(unresolved).toBeDefined();
  const retry = checkout(storage, [rejected(403)]);
  await retry.action('retry-order', 'click');
  expect(retry.requests).toEqual(initial.requests);
  expect(storage.get('demo.buyerAttempt')).toBe(unresolved);
  expect(retry.element('checkout-form').hidden).toBe(true);
  expect(retry.element('new-order').disabled).toBe(true);
  const recovered = checkout(storage, [
    Response.json({ id: 'same-order', priceInCents: 100, status: 'pending' }),
  ]);
  await recovered.action('retry-order', 'click');
  expect(recovered.requests).toEqual(initial.requests);
  expect(recovered.element('order-id').textContent).toBe('same-order');
  expect(recovered.element('new-order').disabled).toBe(false);
});
