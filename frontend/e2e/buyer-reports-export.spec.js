import { expect,test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
const require=createRequire(path.resolve('../backend/package.json'));
const ExcelJS=require('exceljs');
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
 await page.getByRole('button',{name:/Export/}).first().click();const pdfPopover=page.locator('.ant-popover:visible');await pdfPopover.getByRole('combobox').click();await page.locator('.ant-select-item-option:visible').filter({hasText:'PDF'}).click();const previewPromise=page.waitForEvent('popup');await pdfPopover.getByRole('button',{name:/Download/}).click();const preview=await previewPromise;await expect(preview).toHaveTitle('Procurement Reporting & Analytics');await expect(preview.getByRole('heading',{name:'Procurement Reporting & Analytics'})).toBeVisible();await expect(preview.locator('tbody')).toContainText('Total RFQs');await expect(preview.locator('tbody')).toContainText(String(kpis.totalRfqs??0));await preview.close();
 await page.reload();await expect(page.getByRole('heading',{name:'Procurement Reporting & Analytics'})).toBeVisible();expect(errors).toEqual([]);
});

test('Buyer report excludes RFQs owned by another buyer tenant', async ({ page, browser }) => {
 const foreignBuyer = f.phase18Procurement;
 expect(foreignBuyer?.organization?.slug).toBeTruthy();
 expect(foreignBuyer?.buyer?.email).toBeTruthy();
 test.setTimeout(120000);

 const loginAndToken = async (target, organizationSlug, account) => {
  await target.goto(`/auth/buyer-login/${organizationSlug}`);
  await target.getByPlaceholder('Email Address').fill(account.email);
  await target.getByPlaceholder('Password').fill(account.password);
  await target.getByRole('button',{name:/sign in/i}).click();
  await expect(target).toHaveURL(/\/buyer\/home/);
  return target.evaluate(()=>JSON.parse(JSON.parse(localStorage.getItem('persist:root')).auth).accessToken);
 };
 const readReport = async (target, token, query='') => {
  const response=await target.request.get(`${base}/bid/reports/buyer${query?`?${query}`:''}`,{headers:{Authorization:`Bearer ${token}`}});
  expect(response.status()).toBe(200);
  const payload=await response.json();
  return payload.data??payload;
 };

 const primaryToken=await loginAndToken(page,f.organization.slug,f.buyer);
 const primaryBefore=await readReport(page,primaryToken);
 const foreignPage=await browser.newPage();
 try {
  const foreignToken=await loginAndToken(foreignPage,foreignBuyer.organization.slug,foreignBuyer.buyer);
  const foreignBefore=await readReport(foreignPage,foreignToken);
  const recentRange=new URLSearchParams({
   fromDate:new Date(Date.now()-60_000).toISOString(),
   toDate:new Date(Date.now()+60_000).toISOString(),
  }).toString();
  const primaryRecentBefore=await readReport(page,primaryToken,recentRange);
  const foreignRecentBefore=await readReport(foreignPage,foreignToken,recentRange);
  const optionsResponse=await foreignPage.request.get(`${base}/bid/options/rfq-form`,{headers:{Authorization:`Bearer ${foreignToken}`}});
  expect(optionsResponse.status()).toBe(200);
  const optionsPayload=await optionsResponse.json();
  const options=optionsPayload.data??optionsPayload;
  const departmentOption=options.departments?.[0];
  expect(departmentOption,'the synthetic tenant must have an RFQ department').toBeTruthy();
  const department=departmentOption.value??departmentOption.label??String(departmentOption);
  const categories=options.departmentCategories?.[department]??[];
  expect(categories.length,'the selected synthetic department must have an RFQ category').toBeGreaterThan(0);
  const categoryOption=categories[0];
  const category=typeof categoryOption==='string'?categoryOption:(categoryOption.value??categoryOption.label);
  const marker=`Synthetic foreign report isolation ${Date.now()}`;
  const recentRangeStart=new URLSearchParams(recentRange).get('fromDate');
  const recentRangeEnd=new URLSearchParams(recentRange).get('toDate');
  const createdResponse=await foreignPage.request.post(`${base}/bid/rfqs`,{
   headers:{Authorization:`Bearer ${foreignToken}`},
   data:{
    title:marker,
    description:'Synthetic cross-tenant report isolation case.',
    requestingDept:department,
    category,
    currency:'INR',
    rfqType:'PRIVATE',
    vendorSelectionMode:'SPECIFIC',
    invitedVendorIds:[foreignBuyer.vendor.id],
    budgetAmount:10000,
    lineItems:[{lineCode:'ISOLATION-1',name:'Synthetic report isolation item',quantity:1,uom:'unit'}],
   },
  });
  const createdPayload=await createdResponse.json();
  expect(createdResponse.status(),JSON.stringify(createdPayload)).toBe(201);
  const createdData=createdPayload.data??createdPayload;
  const createdRfqId=createdData.id??createdData.rfq?.id;
  expect(createdRfqId).toBeTruthy();
  const createdDetailResponse=await foreignPage.request.get(`${base}/bid/rfqs/${createdRfqId}`,{headers:{Authorization:`Bearer ${foreignToken}`}});
  expect(createdDetailResponse.status()).toBe(200);
  const createdDetailPayload=await createdDetailResponse.json();
  const createdRfq=createdDetailPayload.data?.rfq??createdDetailPayload.data??createdDetailPayload.rfq??createdDetailPayload;
  const createdAt=new Date(createdRfq.createdAt);
  expect(Number.isNaN(createdAt.getTime()),JSON.stringify(createdRfq)).toBe(false);

  const foreignAfter=await readReport(foreignPage,foreignToken);
  expect(foreignAfter.executive.kpis.totalRfqs).toBe(foreignBefore.executive.kpis.totalRfqs+1);
  const primaryAfter=await readReport(page,primaryToken);
  expect(primaryAfter.executive.kpis.totalRfqs).toBe(primaryBefore.executive.kpis.totalRfqs);
  expect(JSON.stringify(primaryAfter)).not.toContain(marker);
  const foreignRecentAfter=await readReport(foreignPage,foreignToken,recentRange);
  expect(foreignRecentAfter.executive.kpis.totalRfqs).toBe(foreignRecentBefore.executive.kpis.totalRfqs+1);
  const atCreationRange=new URLSearchParams({fromDate:createdAt.toISOString(),toDate:createdAt.toISOString()}).toString();
  const atCreation=await readReport(foreignPage,foreignToken,atCreationRange);
  expect(atCreation.executive.kpis.totalRfqs).toBe(foreignRecentBefore.executive.kpis.totalRfqs+1);
  const beforeCreationRange=new URLSearchParams({fromDate:recentRangeStart,toDate:new Date(createdAt.getTime()-1).toISOString()}).toString();
  const beforeCreation=await readReport(foreignPage,foreignToken,beforeCreationRange);
  expect(beforeCreation.executive.kpis.totalRfqs).toBe(foreignRecentBefore.executive.kpis.totalRfqs);
  const afterCreationRange=new URLSearchParams({fromDate:new Date(createdAt.getTime()+1).toISOString(),toDate:recentRangeEnd}).toString();
  const afterCreation=await readReport(foreignPage,foreignToken,afterCreationRange);
  expect(afterCreation.executive.kpis.totalRfqs).toBe(0);
  const populatedExport=await foreignPage.request.get(`${base}/bid/reports/buyer/export?${recentRange}`,{headers:{Authorization:`Bearer ${foreignToken}`}});
  expect(populatedExport.status()).toBe(200);
  expect(populatedExport.headers()['content-type']).toContain('spreadsheetml.sheet');
  expect(populatedExport.headers()['content-disposition']).toMatch(/\.xlsx/i);
  const workbook=Buffer.from(await populatedExport.body());
  expect(workbook.subarray(0,2).toString()).toBe('PK');
  expect(workbook.byteLength).toBeGreaterThan(1000);
  const parsedWorkbook=new ExcelJS.Workbook();
  await parsedWorkbook.xlsx.load(workbook);
  const expectedSheets=new Map([
   ['Executive KPIs',{rows:Object.keys(foreignRecentAfter.executive.kpis).length,headers:['Metric','Value']}],
   ['Vendor Performance',{rows:foreignRecentAfter.vendorPerformance.scorecard.length,headers:['Vendor Code','Vendor','Invited','Participated','Won','Lost','Win Rate %','Response Rate %','Avg Rank','Awarded Value']}],
   ['Savings Analysis',{rows:foreignRecentAfter.savings.items.length,headers:['RFQ Code','Title','Category','Department','Budget','Awarded','Budget source','Savings','Savings %']}],
   ['Savings by Month',{rows:foreignRecentAfter.savings.byMonth.length,headers:['Month','RFQs','Budget','Awarded','Savings','Savings %']}],
   ['Savings by Year',{rows:foreignRecentAfter.savings.byYear.length,headers:['Year','RFQs','Budget','Awarded','Savings','Savings %']}],
   ['Spend by RFQ',{rows:foreignRecentAfter.spend.byRfq.length,headers:['RFQ Code','Title','Vendor','Category','Department','Spend']}],
   ['Spend by Month',{rows:foreignRecentAfter.spend.byMonth.length,headers:['Month','RFQs','Spend']}],
   ['Spend by Year',{rows:foreignRecentAfter.spend.byYear.length,headers:['Year','RFQs','Spend']}],
   ['Aging RFQs',{rows:foreignRecentAfter.rfq.agingReport.length,headers:['RFQ Code','Title','Status','Age (days)','Department','Deadline','Overdue']}],
   ['Team Performance',{rows:foreignRecentAfter.team.buyerPerformance.length,headers:['Buyer','RFQs Managed','RFQs Awarded','Savings Generated','Avg Cycle (days)']}],
  ]);
  const expectedSheetNames=[...expectedSheets.entries()].filter(([,expected])=>expected.rows>0).map(([name])=>name);
  expect(parsedWorkbook.worksheets.map(sheet=>sheet.name)).toEqual(expectedSheetNames);
  for(const [name,expected] of expectedSheets){
   if(expected.rows===0)continue;
   const sheet=parsedWorkbook.getWorksheet(name);
   expect(sheet,`${name} should be present when its report data is nonempty`).toBeTruthy();
   expect(sheet.getRow(1).values.slice(1).map(value=>String(value??''))).toEqual(expected.headers);
   expect(sheet.rowCount-1).toBe(expected.rows);
  }
  const totalRfqsRow=parsedWorkbook.getWorksheet('Executive KPIs').getRows(2,parsedWorkbook.getWorksheet('Executive KPIs').rowCount-1).find(row=>row.getCell(1).text==='totalRfqs');
  expect(totalRfqsRow?.getCell(2).text).toBe(String(foreignRecentAfter.executive.kpis.totalRfqs));
  const primaryRecentAfter=await readReport(page,primaryToken,recentRange);
  expect(primaryRecentAfter.executive.kpis.totalRfqs).toBe(primaryRecentBefore.executive.kpis.totalRfqs);
 } finally {
  await foreignPage.close();
 }
});
