ALTER TABLE appointments ADD COLUMN deposit_cents INTEGER NOT NULL DEFAULT 0;
ALTER TABLE appointments ADD COLUMN payment_state TEXT NOT NULL DEFAULT 'none' CHECK(payment_state IN ('none','processing','paid','failed'));
ALTER TABLE appointments ADD COLUMN square_payment_id TEXT;
CREATE UNIQUE INDEX appointments_square_payment ON appointments(square_payment_id) WHERE square_payment_id IS NOT NULL;
