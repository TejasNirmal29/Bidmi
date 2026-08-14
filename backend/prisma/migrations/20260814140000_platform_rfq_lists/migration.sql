-- Buyer-customisable RFQ category and department lists.
ALTER TABLE "platform_config"
  ADD COLUMN IF NOT EXISTS "rfqCategories" TEXT[] NOT NULL DEFAULT ARRAY[
    'IT Hardware',
    'IT Services',
    'Software',
    'Office Supplies',
    'Logistics',
    'Consulting',
    'Furniture',
    'Marketing',
    'HR Services'
  ]::TEXT[];

ALTER TABLE "platform_config"
  ADD COLUMN IF NOT EXISTS "departments" TEXT[] NOT NULL DEFAULT ARRAY[
    'IT',
    'Finance',
    'Admin',
    'Operations',
    'HR',
    'Strategy',
    'Marketing',
    'Procurement'
  ]::TEXT[];

UPDATE "platform_config"
SET "rfqCategories" = ARRAY[
  'IT Hardware',
  'IT Services',
  'Software',
  'Office Supplies',
  'Logistics',
  'Consulting',
  'Furniture',
  'Marketing',
  'HR Services'
]::TEXT[]
WHERE COALESCE(cardinality("rfqCategories"), 0) = 0;

UPDATE "platform_config"
SET "departments" = ARRAY[
  'IT',
  'Finance',
  'Admin',
  'Operations',
  'HR',
  'Strategy',
  'Marketing',
  'Procurement'
]::TEXT[]
WHERE COALESCE(cardinality("departments"), 0) = 0;
