-- Disposable lab fault schedule; rows are scoped to orders and removed with the tenant.
CREATE TABLE payment_delivery_faults (
  order_id uuid PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,
  remaining_failures integer NOT NULL CHECK (remaining_failures BETWEEN 0 AND 3)
);
