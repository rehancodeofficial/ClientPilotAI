-- Plan prices, renewal requests and payments are in Pakistani rupees.
-- The server always writes the currency itself; this only changes the default.
ALTER TABLE public.billing_requests ALTER COLUMN currency SET DEFAULT 'PKR';
ALTER TABLE public.payments ALTER COLUMN currency SET DEFAULT 'PKR';
