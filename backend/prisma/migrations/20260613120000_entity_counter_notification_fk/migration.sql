-- EntityCounter table for concurrency-safe entity code generation
CREATE TABLE "entity_counters" (
    "entityType" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "lastValue" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "entity_counters_pkey" PRIMARY KEY ("entityType","year")
);

-- Remove orphan notifications before adding FK
DELETE FROM "notifications"
WHERE "userId" NOT IN (SELECT "id" FROM "users");

-- Add Notification → User foreign key
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
