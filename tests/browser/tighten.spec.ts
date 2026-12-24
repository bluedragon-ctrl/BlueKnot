import { expect, test } from '@playwright/test';

test('cleans up and tightens in 3D, and works the ropes out again when a setting changes', async ({
  page,
}, testInfo) => {
  const { query, backend } = testInfo.project.metadata as { query: string; backend: string };
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  await page.goto(`./${query}`);
  const status = page.locator('#status');
  await expect(status).toContainText(backend, { timeout: 60_000 });

  // Over both blue ropes, and back under them.
  await page.mouse.move(546, 157);
  await page.mouse.down();
  await page.mouse.move(540, 270, { steps: 6 });
  await page.mouse.move(430, 290, { steps: 6 });
  await page.mouse.move(425, 340, { steps: 3 });
  await page.keyboard.down('Shift');
  await page.mouse.move(540, 345, { steps: 6 });
  await page.keyboard.up('Shift');
  await page.mouse.up();
  const isIdle = () => expect(status).toContainText('Drag the yellow end', { timeout: 60_000 });
  await isIdle();

  // The hook was drawn without room for its strands.
  await page.keyboard.press('c');
  await expect(status).toContainText('Cleaned up', { timeout: 60_000 });
  await page.screenshot({ path: testInfo.outputPath('cleaned.png') });
  await page.getByRole('button', { name: 'Clean up' }).click();
  await expect(status).toContainText('Nothing needed cleaning up');

  const button = await page.getByRole('button', { name: 'Tighten' }).boundingBox();
  if (!button) throw new Error('The button is missing');
  await page.mouse.move(button.x + 10, button.y + 10);
  await page.mouse.down();
  await expect(status).toContainText(/[1-9][\d.]* cm tightened/, { timeout: 60_000 });
  await page.mouse.up();
  await expect(page.locator('#thickness')).toBeEnabled();
  await page.screenshot({ path: testInfo.outputPath('tightened.png') });

  // Each choice is worked out from the same steps, in the worker where that takes long.
  await page.getByLabel('Rope thickness').fill('10');
  await isIdle();
  const before = await page.locator('canvas').screenshot();
  await page.getByLabel('Single red rope').check();
  await isIdle();
  await expect
    .poll(async () => (await page.locator('canvas').screenshot()).equals(before))
    .toBe(false);
  expect(errors).toEqual([]);
});
