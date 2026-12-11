CREATE TABLE tenants (
  id uuid PRIMARY KEY
);
CREATE TABLE principals (
  token_digest text PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('merchant', 'buyer'))
);
CREATE TABLE products (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  price_in_cents integer NOT NULL CHECK (price_in_cents > 0),
  UNIQUE (tenant_id, id)
);
CREATE TABLE orders (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  product_id uuid NOT NULL,
  idempotency_key text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'failed')),
  price_in_cents integer NOT NULL CHECK (price_in_cents > 0),
  payment_effect_count integer NOT NULL DEFAULT 0 CHECK (payment_effect_count >= 0),
  UNIQUE (tenant_id, idempotency_key),
  FOREIGN KEY (tenant_id, product_id) REFERENCES products(tenant_id, id) ON DELETE CASCADE
);
CREATE TABLE payment_events (
  event_id text PRIMARY KEY,
  order_id uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  status text NOT NULL CHECK (status IN ('paid', 'failed'))
);
CREATE INDEX principals_tenant ON principals(tenant_id);
CREATE INDEX payment_events_order ON payment_events(order_id);
