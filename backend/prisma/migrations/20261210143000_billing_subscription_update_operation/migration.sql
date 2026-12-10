-- Durable journal for buyer initiated Razorpay plan updates.
ALTER TYPE "BillingProviderOperationType" ADD VALUE IF NOT EXISTS 'SUBSCRIPTION_UPDATE';
