import {expect,test} from '@playwright/test';
import {readFile} from 'node:fs/promises';import path from 'node:path';
const fixture=JSON.parse(await readFile(path.resolve(process.env.PHASE14_FIXTURE_FILE),'utf8'));const demo=fixture.phase14IravyaDemo;
test('Admin creates and submits an Iravya request for company approval',async({page})=>{
 test.setTimeout(180000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(`/auth/buyer-login/${demo.organizationSlug}`);await page.getByPlaceholder('Email Address').fill(demo.buyer.email);await page.getByPlaceholder('Password').fill(demo.buyer.password);await page.getByRole('button',{name:/sign in/i}).click();await expect(page).toHaveURL(/\/buyer\/home/);
 await page.goto('/buyer/iravya-procurement/create');await expect(page.getByRole('heading',{name:'New service request'})).toBeVisible();
 await page.getByRole('button',{name:/Submit for approval/}).click();await expect(page.getByText('Enter a title with at least 3 characters')).toBeVisible();
 const title=`QA Iravya ${Date.now()}`;await page.getByPlaceholder('e.g. Office equipment for new branch').fill(title);
 await page.getByRole('combobox',{name:'Category'}).click();await page.locator('.ant-select-item-option:visible').filter({hasText:'Furniture'}).first().click();
 await page.getByRole('combobox',{name:'Item',exact:true}).click();await page.locator('.ant-select-item-option:visible').filter({hasText:'Executive Chairs'}).first().click();
 await page.getByPlaceholder('Company, office, or site name').fill('QA Synthetic Site');await page.getByPlaceholder('On-site contact').fill('QA Contact');await page.getByPlaceholder('e.g. +91 98765 43210').fill('9876543210');await page.getByPlaceholder('Building, street, area').fill('1 Test Street');await page.getByPlaceholder('City',{exact:true}).fill('Pune');await page.getByPlaceholder('State',{exact:true}).fill('Maharashtra');await page.getByPlaceholder('6-digit PIN code').fill('411001');
 const created=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname.endsWith('/iravya-procurement/requests'));
 await page.getByRole('button',{name:/Submit for approval/}).click();const res=await created;expect(res.status(),await res.text()).toBe(201);const payload=await res.json();const data=payload.data??payload;expect(data.status).toBe('PENDING_APPROVAL');
 await expect(page).toHaveURL(/\/buyer\/iravya-procurement$/);await page.reload();const row=page.getByRole('row').filter({hasText:title});await expect(row).toBeVisible();await row.getByRole('button',{name:'Review request'}).click();
 await page.getByRole('button',{name:/Send to Iravya Procurement/}).click();const modal=page.getByRole('dialog');await expect(modal).toBeVisible();
 const review=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname.endsWith('/review'));await modal.getByRole('button',{name:'Approve and send'}).click();expect((await review).ok()).toBeTruthy();await page.reload();await expect(page.getByText(/Sent to procurement|Approved/).first()).toBeVisible();expect(errors).toEqual([]);
});
