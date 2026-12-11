// Synthetic demo UI. No external resources, payment data, or server-rendered user input.
export const merchantHtml = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>Merchant catalog</title></head>
<body>
<main>
  <h1>Merchant catalog</h1>
  <form id="login-form">
    <label for="merchant-token">Merchant token</label>
    <input id="merchant-token" type="text" autocomplete="off" required>
    <button type="submit">Sign in</button>
  </form>
  <form id="product-form" hidden>
    <label for="product-id">Product ID</label>
    <input id="product-id" required>
    <button type="submit">Load product</button>
  </form>
  <form id="price-form" hidden>
    <p>Current price: <output data-testid="product-price" id="product-price"></output></p>
    <label for="price">Price in cents</label>
    <input id="price" type="number" step="any" required>
    <button type="submit">Save price</button>
  </form>
  <p role="alert" id="error" hidden></p>
</main>
<script src="/merchant.js" defer></script>
</body>
</html>
`;

export const merchantScript = `
const loginForm = document.getElementById('login-form');
const productForm = document.getElementById('product-form');
const priceForm = document.getElementById('price-form');
const merchantToken = document.getElementById('merchant-token');
const productId = document.getElementById('product-id');
const price = document.getElementById('price');
const displayedPrice = document.getElementById('product-price');
const error = document.getElementById('error');
const amount = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const productKey = 'demo.productId';
const tokenKey = 'demo.merchantToken';
let currentProduct;

function showError(message) {
  error.textContent = message;
  error.hidden = !message;
}

function showProduct(product) {
  currentProduct = product.id;
  price.value = String(product.priceInCents);
  displayedPrice.textContent = amount.format(product.priceInCents / 100);
  priceForm.hidden = false;
}

async function request(id, method = 'GET', data) {
  const headers = { Authorization: 'Bearer ' + sessionStorage.getItem(tokenKey) };
  if (data) headers['Content-Type'] = 'application/json';
  const response = await fetch('/products/' + encodeURIComponent(id), {
    method,
    headers,
    ...(data ? { body: JSON.stringify(data) } : {}),
  });
  if (!response.ok) {
    const body = await response.json();
    throw new Error(body.message || 'Catalog request failed');
  }
  return response.json();
}

async function loadProduct(id) {
  showError('');
  try {
    const product = await request(id);
    sessionStorage.setItem(productKey, product.id);
    showProduct(product);
  } catch (cause) {
    showError(cause instanceof Error ? cause.message : 'Catalog request failed');
  }
}

loginForm.addEventListener('submit', (event) => {
  event.preventDefault();
  sessionStorage.setItem(tokenKey, merchantToken.value);
  sessionStorage.removeItem(productKey);
  merchantToken.value = '';
  priceForm.hidden = true;
  productForm.hidden = false;
  loginForm.hidden = true;
});
productForm.addEventListener('submit', (event) => {
  event.preventDefault();
  void loadProduct(productId.value.trim());
});
priceForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  showError('');
  try {
    const updated = await request(currentProduct, 'PATCH', { priceInCents: Number(price.value) });
    showProduct(updated);
  } catch (cause) {
    showError(cause instanceof Error ? cause.message : 'Catalog request failed');
  }
});
if (sessionStorage.getItem(tokenKey)) {
  loginForm.hidden = true;
  productForm.hidden = false;
  const remembered = sessionStorage.getItem(productKey);
  if (remembered) {
    productId.value = remembered;
    void loadProduct(remembered);
  }
}
`;
