import { expect, type Page, test } from '@playwright/test';
import { coloursAt } from './pixels.ts';

async function open(page: Page, metadata: unknown): Promise<string[]> {
  const { query, backend } = metadata as { query: string; backend: string };
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  await page.goto(`./${query}`);
  await expect(page.locator('#status')).toContainText(backend, { timeout: 60_000 });
  return errors;
}

const turns = async (page: Page) =>
  Number(/([\d.]+) turns/.exec((await page.locator('#status').textContent()) ?? '')?.[1]);

test('wraps the loose rope around several times, turning the view with Space', async ({
  page,
}, testInfo) => {
  // Every mouse step waits for a picture, so there are only a few.
  const errors = await open(page, testInfo.project.metadata);
  const status = page.locator('#status');

  await page.mouse.move(546, 157);
  await page.mouse.down();
  await expect(status).toContainText('Esc to cancel');
  let y = 157;
  for (let i = 0; i < 12; i++) {
    y += 12;
    await page.mouse.move(590, y, { steps: 2 });
    await expect(status).toContainText('turns');
    // Turning the view leaves the rope where it is.
    await page.keyboard.down('Space');
    await expect(status).toContainText('release Space');
    await page.mouse.move(410, y, { steps: 2 });
    await page.keyboard.up('Space');
    await expect(status).toContainText('Esc to cancel');
  }
  await page.mouse.move(500, y + 5, { steps: 2 });
  await expect.poll(() => turns(page)).toBeGreaterThan(2.5);
  await page.screenshot({ path: testInfo.outputPath('wrapped.png') });
  await page.mouse.up();
  await expect(status).toContainText('Drag the yellow end');
  expect(errors).toEqual([]);
});

test('pulls, mirrors, cancels and resets', async ({ page }, testInfo) => {
  const errors = await open(page, testInfo.project.metadata);
  const status = page.locator('#status');
  /** Where the ropes are, halfway between the upper two knots: left, middle and right. */
  const look = async () => {
    const row = await coloursAt(page, 430, 290, 90);
    const blue = (from: number, to: number) =>
      row.slice(from, to).some(([red = 0, , b = 0]) => b - red > 30);
    return [blue(0, 25), blue(38, 50), blue(68, 90)];
  };
  const closed = [false, true, false];
  const away = () => page.mouse.move(850, 200);
  const pull = async (x: number) => {
    await page.mouse.move(468, 290);
    await page.mouse.down();
    await page.mouse.move(x, 290, { steps: 8 });
  };

  await away();
  await expect.poll(look, { timeout: 60_000 }).toEqual(closed);

  await pull(440);
  await expect(status).toContainText('Esc to cancel');
  await expect(status).not.toContainText('Taut');
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await away();
  await expect.poll(look, { timeout: 30_000 }).toEqual(closed);

  await page.keyboard.press('m');
  await expect(page.getByLabel('Mirror pulls')).toBeChecked();
  await pull(440);
  await page.mouse.up();
  await page.keyboard.press('m');
  await away();
  await expect.poll(look, { timeout: 30_000 }).toEqual([true, false, true]);
  await page.screenshot({ path: testInfo.outputPath('mirrored.png') });

  await page.getByRole('button', { name: 'Reset' }).click();
  await away();
  await expect.poll(look, { timeout: 30_000 }).toEqual(closed);

  await pull(380);
  await expect(status).toContainText('Taut');
  await page.screenshot({ path: testInfo.outputPath('taut.png') });
  await page.mouse.up();
  expect(errors).toEqual([]);
});

test('passes under a rope while Shift is held', async ({ page }, testInfo) => {
  const errors = await open(page, testInfo.project.metadata);
  const status = page.locator('#status');
  await page.mouse.move(546, 157);
  await page.mouse.down();
  await page.mouse.move(546, 290, { steps: 6 });
  await expect(status).toContainText('Going over');
  await page.keyboard.down('Shift');
  await expect(status).toContainText('Going under');
  await page.mouse.move(425, 290, { steps: 12 });
  await page.keyboard.up('Shift');
  await expect(status).toContainText('Going over');
  await page.mouse.up();
  await page.mouse.move(850, 200);

  // The blue ropes are still visible where the red one passes. A rope on top would hide them.
  const isBlue = async () => {
    const row = await coloursAt(page, 462, 290, 26);
    return row.filter(([red = 0, , blue = 0]) => blue - red > 30).length;
  };
  await expect.poll(isBlue, { timeout: 30_000 }).toBeGreaterThan(8);
  await page.screenshot({ path: testInfo.outputPath('under.png') });
  expect(errors).toEqual([]);
});

test('moves a part of the loose rope', async ({ page }, testInfo) => {
  const errors = await open(page, testInfo.project.metadata);
  const status = page.locator('#status');
  await page.mouse.move(546, 157);
  await page.mouse.down();
  await page.mouse.move(546, 420, { steps: 10 });
  await expect(status).toContainText('rope left');
  await page.mouse.up();

  /** Whether there is red rope around this place, halfway down the laid rope. */
  const isRed = async (x: number) => {
    const row = await coloursAt(page, x - 5, 290, 10);
    return row.some(([red = 0, green = 0, blue = 0]) => red > 1.8 * green && red > 1.8 * blue);
  };
  await page.mouse.move(850, 200);
  await expect.poll(() => isRed(546), { timeout: 30_000 }).toBe(true);
  expect(await isRed(510)).toBe(false);

  await page.mouse.move(546, 290);
  await page.mouse.down();
  await page.mouse.move(510, 290, { steps: 8 });
  await expect(status).toContainText('rope left');
  await expect(status).not.toContainText('turns');
  await page.mouse.up();
  await page.mouse.move(850, 200);
  await expect.poll(() => isRed(510), { timeout: 30_000 }).toBe(true);
  expect(await isRed(546)).toBe(false);
  await page.screenshot({ path: testInfo.outputPath('moved.png') });

  // The blue ropes are in the way.
  await page.getByLabel('Stop at ropes').check();
  await page.mouse.move(510, 290);
  await page.mouse.down();
  await page.mouse.move(420, 290, { steps: 10 });
  await expect(status).toContainText('Something is in the way');
  await page.screenshot({ path: testInfo.outputPath('stopped.png') });
  await page.keyboard.press('Escape');
  await page.mouse.up();

  // Without the switch it passes them, and under them with Shift.
  await page.getByLabel('Stop at ropes').uncheck();
  await page.mouse.move(510, 290);
  await page.mouse.down();
  await page.mouse.move(420, 290, { steps: 10 });
  await expect(status).toContainText('Going over');
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await page.mouse.move(510, 290);
  await page.mouse.down();
  await page.keyboard.down('Shift');
  await page.mouse.move(420, 290, { steps: 10 });
  await expect(status).toContainText('Going under');
  await page.mouse.up();
  await page.keyboard.up('Shift');
  await page.mouse.move(850, 200);
  await expect.poll(() => isRed(420), { timeout: 30_000 }).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('loop-under.png') });
  expect(errors).toEqual([]);
});

test('tightens the loose rope while the button is held', async ({ page }, testInfo) => {
  const errors = await open(page, testInfo.project.metadata);
  const status = page.locator('#status');
  const text = async () => (await status.textContent()) ?? '';
  const amount = async () => Number(/([\d.]+) cm tightened/.exec(await text())?.[1]);
  const left = async () => Number(/(\d+) cm of rope left/.exec(await text())?.[1]);

  // A loop over the blue ropes and back, which holds nothing.
  await page.mouse.move(546, 157);
  await page.mouse.down();
  for (const [x, y] of [
    [546, 270],
    [400, 270],
    [400, 330],
    [546, 340],
  ] as const) {
    await page.mouse.move(x, y, { steps: 10 });
  }
  await expect(status).toContainText('rope left');
  await page.mouse.up();

  const button = page.getByRole('button', { name: 'Tighten' });
  await button.click();
  await expect.poll(amount, { timeout: 60_000 }).toBeGreaterThanOrEqual(2);
  // A click ends by itself, long before the rope is tight.
  await page.waitForTimeout(500);
  const [clicked, before] = [await amount(), await left()];
  expect(clicked).toBeLessThan(5);
  expect(await text()).not.toContain('Tight:');

  await button.hover();
  await page.mouse.down();
  await expect(status).toContainText('Tight: nothing more to take out', { timeout: 120_000 });
  await page.mouse.up();
  expect(await left()).toBeGreaterThan(before + 5);
  await page.screenshot({ path: testInfo.outputPath('tight.png') });
  expect(errors).toEqual([]);
});

test('tightens the loose rope with the T key', async ({ page }, testInfo) => {
  const errors = await open(page, testInfo.project.metadata);
  const status = page.locator('#status');
  const amount = async () =>
    Number(/([\d.]+) cm tightened/.exec((await status.textContent()) ?? '')?.[1]);

  await page.mouse.move(546, 157);
  await page.mouse.down();
  for (const [x, y] of [
    [546, 270],
    [400, 270],
    [400, 330],
    [546, 340],
  ] as const) {
    await page.mouse.move(x, y, { steps: 10 });
  }
  await expect(status).toContainText('rope left');
  // Nothing happens while the mouse holds a rope.
  await page.keyboard.press('t');
  await page.waitForTimeout(500);
  await expect(status).toContainText('Esc to cancel');
  await page.mouse.up();

  await page.keyboard.press('t');
  await expect.poll(amount, { timeout: 60_000 }).toBeGreaterThanOrEqual(2);
  await page.waitForTimeout(500);
  expect(await amount()).toBeLessThan(5);

  await page.keyboard.down('t');
  await expect(status).toContainText('Tight: nothing more to take out', { timeout: 120_000 });
  await page.keyboard.up('t');
  expect(errors).toEqual([]);
});

test('pins the loose rope, so that it stays when tightened', async ({ page }, testInfo) => {
  const errors = await open(page, testInfo.project.metadata);
  const status = page.locator('#status');
  // A loop to the right, which tightening would pull straight.
  await page.mouse.move(546, 157);
  await page.mouse.down();
  for (const [x, y] of [
    [585, 230],
    [585, 330],
    [546, 420],
  ] as const) {
    await page.mouse.move(x, y, { steps: 8 });
  }
  await page.mouse.up();
  await page.mouse.move(850, 200);
  // Pinning needs its own mode, which says so.
  await expect(page.locator('#pin-mode')).toBeHidden();
  await page.keyboard.press('p');
  await expect(page.locator('#pin-mode')).toBeVisible();
  await expect(status).toContainText('click or drag along the red rope to pin it');

  /** Whether there is a pin here. The rope is much darker. */
  const isPin = async () => {
    const row = await coloursAt(page, 577, 277, 20);
    return row.filter((c) => c.length > 0 && c.slice(0, 3).every((v) => v > 170)).length > 3;
  };
  await expect.poll(isPin, { timeout: 30_000 }).toBe(false);
  await page.mouse.click(585, 280);
  await page.mouse.move(850, 200);
  await expect.poll(isPin, { timeout: 30_000 }).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('pinned.png') });

  const button = page.getByRole('button', { name: 'Tighten' });
  const tighten = async () => {
    await button.hover();
    await page.mouse.down();
    await expect(status).toContainText('Tight: nothing more to take out', { timeout: 120_000 });
    await page.mouse.up();
    await page.mouse.move(850, 200);
  };
  await tighten();
  expect(await isPin()).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('pinned-tight.png') });

  // Another click removes it, and the rope goes straight.
  await page.mouse.click(585, 280);
  await page.mouse.move(850, 200);
  await expect.poll(isPin, { timeout: 30_000 }).toBe(false);

  // Dragging along the rope pins that stretch.
  await page.mouse.move(585, 280);
  await page.mouse.down();
  await page.mouse.move(572, 215, { steps: 6 });
  await expect(status).toContainText(/Pinning [1-9]\d* cm/);
  await page.mouse.up();
  await page.mouse.move(850, 200);
  await expect.poll(isPin, { timeout: 30_000 }).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('pinned-stretch.png') });

  // Outside the mode, a click pins nothing.
  await page.mouse.click(585, 280);
  await expect.poll(isPin, { timeout: 30_000 }).toBe(false);
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.locator('#pin-mode')).toBeHidden();
  await page.mouse.click(585, 280);
  await page.mouse.move(850, 200);
  await page.waitForTimeout(500);
  expect(await isPin()).toBe(false);
  expect(errors).toEqual([]);
});

test('locks a knot with its check, so that tightening leaves it', async ({ page }, testInfo) => {
  const errors = await open(page, testInfo.project.metadata);
  const status = page.locator('#status');
  await page.mouse.move(546, 157);
  await page.mouse.down();
  await page.mouse.move(546, 270, { steps: 8 });
  await page.mouse.move(400, 270, { steps: 12 });
  await page.keyboard.down('Shift');
  await page.mouse.move(400, 325, { steps: 6 });
  await page.mouse.move(560, 325, { steps: 14 });
  await page.keyboard.up('Shift');
  await page.mouse.up();
  await expect(page.getByRole('checkbox', { name: 'Lock this knot' })).toHaveCount(0);
  await page.keyboard.press('p');
  await page.getByRole('checkbox', { name: 'Lock this knot' }).click();
  const locked = page.getByRole('checkbox', { name: 'Unlock this knot' });
  await expect(locked).toBeChecked();
  const place = await locked.boundingBox();

  await page.getByRole('button', { name: 'Tighten' }).hover();
  await page.mouse.down();
  await expect(status).toContainText('Tight: nothing more to take out', { timeout: 120_000 });
  await page.mouse.up();
  await expect(locked).toBeChecked();
  const after = await locked.boundingBox();
  expect(Math.abs((after?.x ?? 0) - (place?.x ?? 99))).toBeLessThan(2);
  await page.screenshot({ path: testInfo.outputPath('locked-tight.png') });

  await locked.click();
  await expect(page.getByRole('checkbox', { name: 'Lock this knot' })).not.toBeChecked();
  expect(errors).toEqual([]);
});

test('a hooked rope pulls the blue ropes open when tightened', async ({ page }, testInfo) => {
  const errors = await open(page, testInfo.project.metadata);
  const status = page.locator('#status');
  // Over both blue ropes, and back under them.
  await page.mouse.move(546, 157);
  await page.mouse.down();
  await page.mouse.move(546, 270, { steps: 8 });
  await page.mouse.move(400, 270, { steps: 12 });
  await page.keyboard.down('Shift');
  await page.mouse.move(400, 325, { steps: 6 });
  await page.mouse.move(560, 325, { steps: 14 });
  await page.keyboard.up('Shift');
  await page.mouse.move(580, 380, { steps: 6 });
  await expect(status).toContainText('rope left');
  await page.mouse.up();
  await page.mouse.move(850, 200);
  /** Columns with blue rope just below the hook. */
  const blue = async () => {
    const row = await coloursAt(page, 430, 325, 140);
    return row.flatMap(([red = 0, , b = 0], x) => (b - red > 30 ? [430 + x] : []));
  };
  const before = Math.max(...(await blue()));
  await page.screenshot({ path: testInfo.outputPath('hooked.png') });

  await page.getByRole('button', { name: 'Tighten' }).hover();
  await page.mouse.down();
  await expect(status).toContainText('Tight: nothing more to take out', { timeout: 120_000 });
  await page.mouse.up();
  await page.mouse.move(850, 200);
  await expect.poll(async () => Math.max(...(await blue()))).toBeGreaterThan(before + 8);
  await page.screenshot({ path: testInfo.outputPath('opened.png') });
  expect(errors).toEqual([]);
});

test('lists the shortcuts, switches with O and returns to the starting view with H', async ({
  page,
}, testInfo) => {
  const errors = await open(page, testInfo.project.metadata);
  const list = page.getByRole('heading', { name: 'Shortcuts' });
  await page.keyboard.press('?');
  await expect(list).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('shortcuts.png') });
  await page.keyboard.press('?');
  await expect(list).toBeHidden();
  await page.getByRole('button', { name: 'Shortcuts' }).click();
  await expect(list).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(list).toBeHidden();

  await page.keyboard.press('o');
  await expect(page.getByLabel('Stop at ropes')).toBeChecked();
  await page.keyboard.press('o');
  await expect(page.getByLabel('Stop at ropes')).not.toBeChecked();

  // The blue ropes halfway between the upper two knots, as columns of the picture.
  const blue = async () => {
    const row = await coloursAt(page, 430, 290, 90);
    return row.map(([red = 0, , b = 0]) => (b - red > 30 ? '#' : '.')).join('');
  };
  await page.mouse.move(850, 200);
  await expect.poll(blue, { timeout: 60_000 }).toContain('#');
  await page.waitForTimeout(1000);
  const start = await blue();
  await page.mouse.down();
  await page.mouse.move(700, 250, { steps: 8 });
  await page.mouse.up();
  await expect.poll(blue, { timeout: 30_000 }).not.toBe(start);
  // While the view is still coasting.
  await page.keyboard.press('h');
  await expect.poll(blue, { timeout: 30_000 }).toBe(start);
  await page.waitForTimeout(1000);
  expect(await blue()).toBe(start);
  expect(errors).toEqual([]);
});

test('the right button rotates over a rope', async ({ page }, testInfo) => {
  await open(page, testInfo.project.metadata);
  const status = page.locator('#status');
  const canvas = page.locator('canvas');
  await page.mouse.move(468, 290);
  await page.waitForTimeout(1000);
  const before = await canvas.screenshot();
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(560, 290, { steps: 5 });
  await page.mouse.up({ button: 'right' });
  await expect(status).toContainText('Drag the yellow end');
  await expect.poll(async () => (await canvas.screenshot()).equals(before)).toBe(false);
});
