-- ============================================================================
-- 0004: Payment tracking columns + admin stats function
-- ============================================================================

ALTER TABLE public.document_jobs
    ADD COLUMN payment_order_id TEXT,          -- Razorpay order id (when gateway enabled)
    ADD COLUMN payment_id TEXT;                -- Razorpay payment id after capture

-- Aggregate dashboard stats. Guarded by jwt_role(): callable by the backend
-- on behalf of an admin (clientAsUser), never by regular users.
CREATE OR REPLACE FUNCTION public.admin_stats()
RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
    SELECT CASE
        WHEN public.jwt_role() = 'ADMIN' THEN jsonb_build_object(
            'total_jobs',        (SELECT count(*) FROM document_jobs),
            'completed_jobs',    (SELECT count(*) FROM document_jobs WHERE status = 'COMPLETED'),
            'failed_jobs',       (SELECT count(*) FROM document_jobs WHERE status = 'FAILED'),
            'revenue',           (SELECT COALESCE(sum(total_charged), 0) FROM document_jobs WHERE payment_status = 'PAID'),
            'commission_earned', (SELECT COALESCE(sum(vendor_cut), 0) FROM document_jobs WHERE status = 'COMPLETED' AND vendor_id IS NOT NULL),
            'payouts_paid',      (SELECT COALESCE(sum(amount), 0) FROM vendor_payouts WHERE status = 'PAID'),
            'payouts_held',      (SELECT COALESCE(sum(amount), 0) FROM vendor_payouts WHERE status IN ('REQUESTED', 'APPROVED')),
            'customers',         (SELECT count(*) FROM profiles WHERE role = 'CUSTOMER'),
            'vendors',           (SELECT count(*) FROM profiles WHERE role = 'VENDOR')
        )
        ELSE NULL
    END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_stats() TO authenticated;
