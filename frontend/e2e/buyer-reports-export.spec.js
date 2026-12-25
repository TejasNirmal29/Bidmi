import { expect,test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
const f=JSON.parse(await readFile(path.resolve(process.env.PHASE14_FIXTURE_FILE),'utf8'));
const base=`${process.env.BIDMI_E2E_BACKEND_URL.replace(/\/$/,'')}/api/v1`;
test('Admin report shows API metrics and exports a CSV summary',async({page},info)=>{
 test.setTimeout(120000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(`/auth/buyer-login/${f.organization.slug}`);await page.getByPlaceholder('Email Address').fill(f.buyer.email);await page.getByPlaceholder('Password').fill(f.buyer.password);await page.getByRole('button',{name:/sign in/i}).click();await expect(page).toHaveURL(/\/buyer\/home/);
 const token=await page.evaluate(()=>JSON.parse(JSON.parse(localStorage.getItem('persist:root')).auth).accessToken);
 const response=await page.request.get(`${base}/bid/reports/buyer`,{headers:{Authorization:`Bearer ${token}`}});expect(response.status()).toBe(200);const payload=await response.json();const kpis=(payload.data??payload).executive.kpis;
 await page.goto('/buyer/reports');await expect(page.getByRole('heading',{name:'Procurement Reporting & Analytics'})).toBeVisible();await expect(page.getByText('Total RFQs',{exact:true}).first()).toBeVisible();
 await page.waitForLoadState('networkidle'); await expect.poll(async()=>{if(await page.getByText('Export procurement report',{exact:true}).isVisible()) return true; await page.getByRole('button',{name:/Export/}).first().click(); return await page.getByText('Export procurement report',{exact:true}).isVisible();},{timeout:15000}).toBe(true);
 const pop=page.locator('.ant-popover:visible');await pop.getByRole('combobox').click();await page.locator('.ant-select-item-option:visible').filter({hasText:'CSV'}).click();
 const download=page.waitForEvent('download');await pop.getByRole('button',{name:/Download/}).click();const file=await download;expect(file.suggestedFilename()).toMatch(/\.csv$/i);const p=info.outputPath(file.suggestedFilename());await file.saveAs(p);const csv=await readFile(p,'utf8');expect(csv).toContain('Metric,Value');expect(csv).toContain(`Total RFQs,${kpis.totalRfqs??0}`);
 await page.reload();await expect(page.getByRole('heading',{name:'Procurement Reporting & Analytics'})).toBeVisible();expect(errors).toEqual([]);
});
