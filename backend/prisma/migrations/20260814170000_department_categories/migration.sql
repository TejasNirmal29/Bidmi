-- Categories belong to a department. Flattened rfqCategories stays for vendor filters.
ALTER TABLE "platform_config"
  ADD COLUMN IF NOT EXISTS "departmentCategories" JSONB NOT NULL DEFAULT '{}'::jsonb;

UPDATE "platform_config"
SET "departmentCategories" = '{
  "IT": ["IT Hardware", "IT Services", "Software"],
  "Finance": ["Consulting"],
  "Admin": ["Office Supplies", "Furniture"],
  "Operations": ["Logistics"],
  "HR": ["HR Services"],
  "Strategy": ["Consulting"],
  "Marketing": ["Marketing"],
  "Procurement": ["Office Supplies", "Logistics"]
}'::jsonb
WHERE "departmentCategories" = '{}'::jsonb;

UPDATE "platform_config"
SET "rfqCategories" = ARRAY[
  'IT Hardware',
  'IT Services',
  'Software',
  'Consulting',
  'Office Supplies',
  'Furniture',
  'Logistics',
  'HR Services',
  'Marketing'
]::TEXT[]
WHERE COALESCE(cardinality("rfqCategories"), 0) = 0;
