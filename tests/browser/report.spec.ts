import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { expect, test } from '@playwright/test';
import { parseReport, replayDrag, replayReport } from '../../src/app/report.ts';
import { createCylinder } from '../../src/shapes/cylinder.ts';

test('saves a problem report that can be replayed elsewhere', async ({ page }, testInfo) => {
  const { query, backend } = testInfo.project.metadata as { query: string; backend: string };
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(`./${query}`);
  const status = page.locator('#status');
  await expect(status).toContainText(backend, { timeout: 60_000 });

  // Over both blue ropes.
  await page.mouse.move(546, 157);
  await page.mouse.down();
  await page.mouse.move(546, 290, { steps: 6 });
  await page.mouse.move(425, 290, { steps: 10 });
  await expect(status).toContainText('rope left');
  await page.mouse.up();
  await page.getByRole('button', { name: 'Tighten' }).click();
  await expect(status).toContainText('cm tightened');
  await page.waitForTimeout(1000);

  await page.mouse.move(850, 200);
  const note = page.getByLabel('What is wrong?');
  // Only possible once the ropes rest, which takes a while where pictures are drawn slowly.
  await expect(async () => {
    await page.keyboard.press('r');
    await expect(note).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 60_000 });
  await note.fill('');
  await note.pressSequentially('my rope');
  await expect(note).toHaveValue('my rope');
  await expect(page.getByLabel('Mirror pulls')).not.toBeChecked();

  // A drag turns the view and leaves the ropes and the mark alone. A click marks.
  await page.mouse.move(468, 400);
  await page.mouse.down();
  await page.mouse.move(478, 400, { steps: 3 });
  await page.mouse.up();
  await expect(status).not.toContainText('Marked');
  await page.waitForTimeout(1000);
  await page.mouse.click(500, 290);
  await expect(status).toContainText('Marked');
  await page.screenshot({ path: testInfo.outputPath('marked.png') });

  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save report' }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toMatch(/^blueknot-report-[\d-]+\.json\.gz$/);
  await expect(note).toBeHidden();
  await expect(status).toContainText('Saved blueknot-report');
  const path = testInfo.outputPath(download.suggestedFilename());
  await download.saveAs(path);

  const report = parseReport(gunzipSync(readFileSync(path)).toString('utf8'));
  expect(report.note).toBe('my rope');
  expect(report.app.backend).toBe(backend);
  expect(report.spot?.at.part).toBe('body');
  expect(report.tie.steps.slice(-2).map((step) => step.do)).toEqual(['wrap', 'tighten']);
  const cylinder = createCylinder(report.tie.shape.radius, report.tie.shape.height);
  const { difference, sameCrossings } = replayReport(report, cylinder);
  // Placing points on the round surface may differ in the last digits between Chrome and Node.
  expect(difference).toBeLessThan(1e-6);
  expect(sameCrossings).toBe(true);
  expect(report.lastDrag?.grip.kind).toBe('end');
  expect(report.lastDrag && replayDrag(report.lastDrag, cylinder).length).toBeGreaterThan(5);

  // The picture shows the scene with the ring, not an empty canvas.
  const colours = await page.evaluate(async (source) => {
    const image = new Image();
    image.src = source;
    await image.decode();
    const canvas = new OffscreenCanvas(image.width, image.height);
    const context = canvas.getContext('2d');
    if (!context) throw new Error('No 2D canvas');
    context.drawImage(image, 0, 0);
    const { data } = context.getImageData(0, 0, image.width, image.height);
    const found = { blue: 0, ring: 0 };
    for (let i = 0; i < data.length; i += 4) {
      const [red = 0, green = 0, blue = 0] = data.slice(i, i + 3);
      if (blue - red > 30) found.blue++;
      if (red - green > 100 && blue - green > 60) found.ring++;
    }
    return found;
  }, report.picture);
  expect(colours.blue).toBeGreaterThan(100);
  expect(colours.ring).toBeGreaterThan(50);

  // Ropes can be taken again.
  await page.mouse.move(850, 200);
  await page.keyboard.press('r');
  await page.keyboard.press('Escape');
  await expect(note).toBeHidden();
  await expect(status).toContainText('Drag the yellow end');
  expect(errors).toEqual([]);
});
