// Synthetic buyer UI. Credentials and order attempts stay in this browser session.
export const buyerHtml = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>Buyer checkout</title></head>
<body>
<main>
  <h1>Buyer checkout</h1>
  <form id="login-form">
    <label for="buyer-token">Buyer token</label>
    <input id="buyer-token" type="password" autocomplete="off" required>
    <button type="submit">Sign in</button>
  </form>
  <form id="checkout-form" hidden>
    <label for="product-id">Product ID</label>
    <input id="product-id" required>
    <button type="submit">Place order</button>
  </form>
  <section id="attempt-panel" aria-label="Order details" hidden>
    <div id="order-summary" aria-live="polite" hidden>
      <p>Order ID: <span data-testid="buyer-order-id" id="order-id"></span></p>
      <p>Order total: <span data-testid="buyer-order-total" id="order-total"></span></p>
      <p>Order status: <span data-testid="buyer-order-status" id="order-status"></span></p>
    </div>
    <button type="button" id="retry-order">Retry order</button>
    <button type="button" id="refresh-status" disabled>Refresh status</button>
    <button type="button" id="new-order" disabled>Start new order</button>
  </section>
  <p id="order-error" role="alert" hidden></p>
</main>
<script src="/buyer.js" defer></script>
</body>
</html>
`;

export function buyerScript(
  incorrectConnectionCopy = false,
  incorrectFailedStatus = false,
): string {
  const checkoutConnectionError = incorrectConnectionCopy
    ? 'Your order was cancelled.'
    : 'Checkout connection interrupted. Retry to recover your order.';
  const failedStatusLabel = incorrectFailedStatus ? 'paid' : 'failed';
  return `
const byId = (id) => document.getElementById(id);
const loginForm = byId('login-form');
const checkoutForm = byId('checkout-form');
const panel = byId('attempt-panel');
const summary = byId('order-summary');
const retryButton = byId('retry-order');
const refreshButton = byId('refresh-status');
const newButton = byId('new-order');
const tokenKey = 'demo.buyerToken';
const attemptKey = 'demo.buyerAttempt';
const currency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
let attempt;
let busy = false;

function showError(message) {
  const error = byId('order-error');
  error.textContent = message;
  error.hidden = !message;
}

function setBusy(value) {
  busy = value;
  retryButton.disabled = value;
  refreshButton.disabled = value || !attempt?.orderId;
  newButton.disabled = value || !attempt?.orderId;
}

function saveAttempt(value) {
  attempt = value;
  sessionStorage.setItem(attemptKey, JSON.stringify(value));
}

function showOrder(order) {
  saveAttempt({ ...attempt, phase: 'confirmed', orderId: order.id });
  byId('order-id').textContent = order.id;
  byId('order-total').textContent = currency.format(order.priceInCents / 100);
  byId('order-status').textContent = order.status === 'failed' ? ${JSON.stringify(failedStatusLabel)} : order.status;
  summary.hidden = false;
}

async function fetchOrder(action, auth) {
  try {
    return action === 'place'
      ? await fetch('/orders', {
          method: 'POST',
          headers: {
            ...auth,
            'Content-Type': 'application/json',
            'Idempotency-Key': attempt.key,
          },
          body: JSON.stringify({ productId: attempt.productId }),
        })
      : await fetch('/orders/' + encodeURIComponent(attempt.orderId), { headers: auth });
  } catch {
    throw new Error(action === 'place'
      ? ${JSON.stringify(checkoutConnectionError)}
      : 'Could not refresh order status. Try again.');
  }
}

async function requestOrder(action, firstDispatch = false) {
  if (busy || !attempt) return;
  showError('');
  setBusy(true);
  const token = sessionStorage.getItem(tokenKey);
  const auth = { Authorization: 'Bearer ' + token };
  try {
    const response = await fetchOrder(action, auth);
    if (!response.ok) {
      const definiteRejection = action === 'place' && firstDispatch &&
        (response.status === 400 || response.status === 403);
      const body = await response.json().catch(() => null);
      if (definiteRejection) resetAttempt();
      throw new Error(body?.message || 'Order request failed');
    }
    showOrder(await response.json());
  } catch (cause) {
    showError(cause instanceof Error ? cause.message : 'Order request failed');
  } finally {
    setBusy(false);
  }
}

function startCheckout() {
  checkoutForm.hidden = false;
  panel.hidden = true;
  summary.hidden = true;
}

function resetAttempt() {
  attempt = undefined;
  sessionStorage.removeItem(attemptKey);
  startCheckout();
}

loginForm.addEventListener('submit', (event) => {
  event.preventDefault();
  sessionStorage.removeItem(attemptKey);
  sessionStorage.setItem(tokenKey, byId('buyer-token').value);
  byId('buyer-token').value = '';
  loginForm.hidden = true;
  startCheckout();
});
checkoutForm.addEventListener('submit', (event) => {
  event.preventDefault();
  if (busy || attempt) return;
  // Persist the unresolved key before dispatch. Reload or retry cannot prove that
  // an earlier response was never committed, even if a subsequent attempt returns 4xx.
  saveAttempt({ productId: byId('product-id').value.trim(), key: crypto.randomUUID(), phase: 'unresolved' });
  checkoutForm.hidden = true;
  panel.hidden = false;
  void requestOrder('place', true);
});
retryButton.addEventListener('click', () => void requestOrder('place'));
refreshButton.addEventListener('click', () => void requestOrder('refresh'));
newButton.addEventListener('click', () => {
  resetAttempt();
  showError('');
});
if (sessionStorage.getItem(tokenKey)) {
  loginForm.hidden = true;
  const previous = sessionStorage.getItem(attemptKey);
  try {
    if (previous) attempt = JSON.parse(previous);
  } catch {
    sessionStorage.removeItem(attemptKey);
  }
  if (attempt) {
    panel.hidden = false;
    setBusy(false);
    if (attempt.orderId) void requestOrder('refresh');
  } else {
    startCheckout();
  }
}
`;
}
