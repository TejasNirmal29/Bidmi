import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(path.resolve('../backend/package.json'));
const ExcelJS = require('exceljs');
const fixture = JSON.parse(await readFile(path.resolve(process.env.PHASE14_FIXTURE_FILE), 'utf8'));

test('Admin downloads the vendor template and imports CSV and XLSX rows safely', async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));

  await page.goto(`/auth/buyer-login/${fixture.organization.slug}`);
  await page.getByPlaceholder('Email Address').fill(fixture.buyer.email);
  await page.getByPlaceholder('Password').fill(fixture.buyer.password);
  await page.getByRole('button', { name: /sign in/i }).click();
  await expect(page).toHaveURL(/\/buyer\/home/);
  const token = await page.evaluate(() => JSON.parse(JSON.parse(localStorage.getItem('persist:root')).auth).accessToken);

  await page.goto('/buyer/vendors/create?tab=bulk');
  await expect(page.getByRole('tab', { name: 'Bulk upload' })).toHaveAttribute('aria-selected', 'true');
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: /Download template/ }).click();
  const templateDownload = await downloadPromise;
  expect(templateDownload.suggestedFilename()).toMatch(/\.xlsx$/i);
  const templatePath = testInfo.outputPath('vendor-template.xlsx');
  await templateDownload.saveAs(templatePath);

  const template = new ExcelJS.Workbook();
  await template.xlsx.readFile(templatePath);
  const templateSheet = template.getWorksheet('Vendors');
  expect(templateSheet).toBeTruthy();
  expect(template.getWorksheet('Instructions')).toBeTruthy();
  const headers = templateSheet.getRow(1).values.slice(1).map((value) => String(value ?? ''));
  for (const header of ['Trading Name', 'Legal Name', 'Email', 'GST', 'PAN']) {
    expect(headers).toContain(header);
  }
  const example = templateSheet.getRow(2).values.slice(1);
  expect(example[headers.indexOf('Email')]).toBe('vendor@example.com');

  const csvStamp = String(Date.now());
  const csvName = `QA Bulk CSV ${csvStamp.slice(-7)}`;
  const csvSample = [...example];
  csvSample[headers.indexOf('Trading Name')] = csvName;
  csvSample[headers.indexOf('Legal Name')] = `${csvName} Private Limited`;
  csvSample[headers.indexOf('Email')] = `qa-bulk-csv-${csvStamp}@example.invalid`;
  const escapeCsv = (value) => `"${String(value ?? '').replaceAll('"', '""')}"`;
  const csvLine = csvSample.map(escapeCsv).join(',');
  const csv = [headers.map(escapeCsv).join(','), csvLine, csvLine].join('\n');

  await page.locator('input[type=file]').setInputFiles({
    name: 'vendors.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(csv),
  });
  const csvResponsePromise = page.waitForResponse((response) =>
    response.request().method() === 'POST' && new URL(response.url()).pathname.endsWith('/vendors/bulk'),
  );
  await page.getByRole('button', { name: 'Upload vendors' }).click();
  const csvResponse = await csvResponsePromise;
  expect(csvResponse.ok(), await csvResponse.text()).toBeTruthy();
  const csvPayload = await csvResponse.json();
  expect(csvPayload.data).toMatchObject({ created: 1, failed: 1, total: 2 });
  expect(csvPayload.data.results[1].reason).toContain('already exists');
  await expect(page.getByText(/1 created, 1 failed/)).toBeVisible();

  const xlsxStamp = String(Date.now());
  const xlsxName = `QA Bulk XLSX ${xlsxStamp.slice(-7)}`;
  const xlsxSample = [...example];
  xlsxSample[headers.indexOf('Trading Name')] = xlsxName;
  xlsxSample[headers.indexOf('Legal Name')] = `${xlsxName} Private Limited`;
  xlsxSample[headers.indexOf('GST')] = `29AABCU${xlsxStamp.slice(-5, -1)}R1Z${xlsxStamp.slice(-1)}`;
  xlsxSample[headers.indexOf('PAN')] = `AABCU${xlsxStamp.slice(-5, -1)}R`;
  xlsxSample[headers.indexOf('Email')] = `qa-bulk-xlsx-${xlsxStamp}@example.invalid`;
  xlsxSample[headers.indexOf('Secondary Email')] = `qa-bulk-xlsx-accounts-${xlsxStamp}@example.invalid`;
  const xlsx = new ExcelJS.Workbook();
  const xlsxSheet = xlsx.addWorksheet('Vendors');
  xlsxSheet.addRow(headers);
  xlsxSheet.addRow(xlsxSample);
  const xlsxBuffer = Buffer.from(await xlsx.xlsx.writeBuffer());

  await page.locator('input[type=file]').setInputFiles({
    name: 'vendors.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: xlsxBuffer,
  });
  const xlsxResponsePromise = page.waitForResponse((response) =>
    response.request().method() === 'POST' && new URL(response.url()).pathname.endsWith('/vendors/bulk'),
  );
  await page.getByRole('button', { name: 'Upload vendors' }).click();
  const xlsxResponse = await xlsxResponsePromise;
  expect(xlsxResponse.ok(), await xlsxResponse.text()).toBeTruthy();
  const xlsxPayload = await xlsxResponse.json();
  expect(xlsxPayload.data).toMatchObject({ created: 1, failed: 0, total: 1 });

  const invalidSample = [...example];
  invalidSample[headers.indexOf('Trading Name')] = `QA Bulk Invalid ${xlsxStamp.slice(-7)}`;
  invalidSample[headers.indexOf('Legal Name')] = 'Synthetic Invalid Email Private Limited';
  invalidSample[headers.indexOf('Email')] = 'not-an-email';
  const invalidCsv = [headers.map(escapeCsv).join(','), invalidSample.map(escapeCsv).join(',')].join('\n');
  await page.locator('input[type=file]').setInputFiles({
    name: 'vendors-invalid.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(invalidCsv),
  });
  const invalidResponsePromise = page.waitForResponse((response) =>
    response.request().method() === 'POST' && new URL(response.url()).pathname.endsWith('/vendors/bulk'),
  );
  await page.getByRole('button', { name: 'Upload vendors' }).click();
  const invalidResponse = await invalidResponsePromise;
  expect(invalidResponse.ok(), await invalidResponse.text()).toBeTruthy();
  const invalidPayload = await invalidResponse.json();
  expect(invalidPayload.data).toMatchObject({ created: 0, failed: 1, total: 1 });
  expect(invalidPayload.data.results[0].reason.toLowerCase()).toContain('email');

  await page.locator('input[type=file]').setInputFiles({
    name: 'vendors-missing-columns.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('Trading Name\nQA Missing Columns Vendor\n'),
  });
  const missingColumnsResponsePromise = page.waitForResponse((response) =>
    response.request().method() === 'POST' && new URL(response.url()).pathname.endsWith('/vendors/bulk'),
  );
  await page.getByRole('button', { name: 'Upload vendors' }).click();
  const missingColumnsResponse = await missingColumnsResponsePromise;
  expect(missingColumnsResponse.status()).toBe(400);
  expect(await missingColumnsResponse.text()).toContain('Missing required column(s)');

  const unsupportedFileResponse = await page.request.post('/api/v1/bid/vendors/bulk', {
    headers: { Authorization: `Bearer ${token}` },
    multipart: {
      file: {
        name: 'vendors.txt',
        mimeType: 'text/plain',
        buffer: Buffer.from('synthetic unsupported file'),
      },
    },
  });
  expect(unsupportedFileResponse.status()).toBe(400);
  expect(await unsupportedFileResponse.text()).toContain('Upload a .csv or .xlsx file');

  await page.goto('/buyer/vendors');
  await expect(page.getByRole('row').filter({ hasText: csvName })).toBeVisible();
  await expect(page.getByRole('row').filter({ hasText: xlsxName })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('row').filter({ hasText: csvName })).toBeVisible();
  await expect(page.getByRole('row').filter({ hasText: xlsxName })).toBeVisible();
  expect(pageErrors).toEqual([]);
});
