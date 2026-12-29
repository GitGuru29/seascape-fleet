import { test } from "node:test";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import puppeteer from "puppeteer-core";

const executablePath =
  process.env.CHROME_PATH ??
  (process.platform === "darwin"
    ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
    : "/usr/bin/google-chrome");

test(
  "responsive preview supports search, keyboard, details, menus and role navigation",
  { timeout: 90000 },
  async (t) => {
    const browser = await puppeteer.launch({
      headless: true,
      executablePath,
      pipe: true,
      timeout: 15000,
      args: [
        "--disable-background-networking",
        "--disable-breakpad",
        "--disable-crashpad-for-testing",
      ],
    });
    t.after(() => browser.close());
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const external = [];
    page.on("request", (req) => {
      if (/^https?:/.test(req.url())) external.push(req.url());
    });
    for (const width of [320, 375, 768, 1440]) {
      await page.setViewport({ width, height: 860 });
      await page.goto(
        pathToFileURL("dist-demo/preview.html").href + "?viewport=" + width + "#/supervisor",
      );
      await page.waitForSelector("button.vehicle");
      assert.equal(await page.$$eval(".vehicle", (all) => all.length), 6);
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
        true,
        `overflow at ${width}`,
      );
      await page.type("input", "003");
      assert.equal(await page.$$eval(".vehicle", (all) => all.length), 1);
      await page.focus("button.vehicle");
      await page.keyboard.press("Enter");
      await page.waitForSelector("dialog[open] .detail-image");
      await page.keyboard.press("Escape");
      await page.waitForSelector("dialog[open]", { hidden: true });
      await page.click('[aria-label="Clear search"]');
      await page.click(".filters button:last-child");
      assert.equal(await page.$$eval(".vehicle", (all) => all.length), 2);
      const nav = width <= 900 ? "dialog[open]" : "aside";
      if (width <= 900) await page.click('[aria-label="Open menu"]');
      await page.click(nav + ' a[href="#/supervisor/checklist"]');
      await page.waitForSelector("details");
      assert.equal(await page.$$eval("details li", (all) => all.length), 27);
      await page.select("select", "admin");
      await page.waitForSelector('a[href="#/admin/users"]');
      await page.waitForSelector(".fleet-tabs");
      await page.click(".fleet-tabs button:nth-child(3)");
      await page.click(".directory .heading-row .primary");
      await page.waitForSelector('dialog[open] input[name="name"]');
      const site = "Site " + width;
      await page.type('input[name="name"]', site);
      await page.click('dialog[open] button[type="submit"]');
      await page.waitForFunction(
        (s) => document.querySelector(".directory-table")?.textContent.includes(s),
        {},
        site,
      );
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      if (width <= 900) await page.click('[aria-label="Open menu"]');
      await page.click(nav + ' a[href="#/admin/users"]');
      await page.waitForSelector('[aria-label="Disable Supervisor 02"]');
      await page.click('[aria-label="Disable Supervisor 02"]');
      await page.waitForSelector('dialog[open] input[type="checkbox"]');
      await page.click('dialog[open] button[type="button"]');
      await page.waitForSelector("dialog[open]", { hidden: true });
      assert.ok(await page.$('[aria-label="Disable Supervisor 02"]'));
      await page.select("select", "executive");
      await page.waitForSelector('a[href="#/executive/vehicles"]');
      if (width <= 900) await page.click('[aria-label="Open menu"]');
      await page.click(nav + ' a[href="#/login"]');
      await page.waitForSelector('.credentials input[type="email"][readonly]');
      await page.click(".credentials .primary");
      await page.waitForSelector('.credentials input[name="repeat"][readonly]');
      await page.click(".credentials .primary");
      await page.waitForSelector("button.vehicle");
    }
    assert.deepEqual(errors, []);
    assert.deepEqual(external, []);
  },
);

test(
  "mobile draft, review, receipt and executive follow-up use one record",
  { timeout: 90000 },
  async (t) => {
    const browser = await puppeteer.launch({
      headless: true,
      executablePath,
      pipe: true,
      timeout: 15000,
      args: [
        "--disable-background-networking",
        "--disable-breakpad",
        "--disable-crashpad-for-testing",
      ],
    });
    t.after(() => browser.close());
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.setViewport({ width: 320, height: 760 });
    await page.goto(pathToFileURL("dist-demo/preview.html").href + "#/supervisor");
    const click = async (selector) => {
      await page.waitForSelector(selector, { visible: true });
      await page.click(selector);
    };
    const fits = async () =>
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    const open = async () => {
      await click(".vehicle-grid .vehicle:nth-child(2)");
      await click("dialog[open] a.primary");
    };
    await open();
    await click(".inspection .paper button.primary");
    await page.waitForSelector("#driver option:nth-child(2)");
    await fits();
    assert.equal(await page.$$eval(".question input:checked", (xs) => xs.length), 0);
    await page.select("#driver", await page.$eval("#driver option:nth-child(2)", (n) => n.value));
    await page.type("#odometer", "0");
    await click('.question input[value="defect"]');
    await click(".action-bar .secondary");
    await page.waitForSelector(".problem");
    await page.type(".question textarea", "Synthetic dent");
    await click(".question .add-item-photo");
    await page.waitForSelector(".photo-actions button.minor:enabled");
    await click(".photo-actions button.minor");
    await page.waitForSelector(".photo-line");
    await fits();
    await click(".photo-line button");
    await page.waitForFunction(
      () => document.querySelector(".photo-preview img")?.naturalWidth > 0,
    );
    await page.keyboard.press("Escape");
    await page.waitForSelector(".photo-preview", { hidden: true });
    await click(".action-bar .secondary");
    await page.waitForFunction(() =>
      document.querySelector(".action-bar output")?.textContent.includes("Saved in demo"),
    );
    await click(".inspection>a.minor");
    await open();
    await page.waitForSelector(".question textarea");
    assert.equal(await page.$eval(".question textarea", (el) => el.value), "Synthetic dent");
    for (let n = 0; n < 6; n++) {
      await page.waitForSelector("#section-" + n + '[aria-expanded="true"]');
      await page.$$eval('.question input[value="ok"]', (buttons) =>
        buttons.forEach((button) => {
          if (!button.closest("fieldset").querySelector("input:checked")) button.click();
        }),
      );
      await fits();
      await click(".action-bar .primary");
    }
    await page.waitForSelector("#attestation");
    assert.ok(await page.$eval(".action-bar .primary", (node) => node.disabled));
    await click("#attestation");
    await click(".action-bar .primary");
    await page.waitForSelector(".receipt strong");
    const reference = await page.$eval(".receipt strong", (n) => n.textContent);
    assert.match(reference, /^DEMO-INS-/);
    await fits();
    await click(".receipt button");
    await page.waitForSelector(".record");
    assert.equal(await page.$(".record .append"), null);
    await page.waitForSelector(".record .photo-line");
    assert.equal(await page.$$eval(".record .photo-line button", (xs) => xs.length), 1);
    await page.waitForFunction(() =>
      document.querySelector(".record")?.textContent.includes("Mock register · Synced"),
    );
    await page.select('select[aria-label="Preview workspace"]', "executive");
    await page.waitForSelector(".vehicle-grid .vehicle");
    await click('[aria-label="Open menu"]');
    await click('dialog[open] a[href="#/executive/inspections"]');
    await page.waitForSelector(".history a");
    await page.$$eval(
      ".history a",
      (links, reference) => links.find((x) => x.textContent.includes(reference)).click(),
      reference,
    );
    await page.waitForSelector(".record .append");
    assert.equal(await page.$eval(".record h1", (n) => n.textContent), reference);
    await page.type(".append textarea", "Check panel");
    await click(".append button");
    await page.waitForFunction(() =>
      document.querySelector(".event")?.textContent.includes("Check panel"),
    );
    await page.type('.append input[name="reason"]', "Clarification");
    await page.type(".paper:last-child .append textarea", "Added detail");
    await click(".paper:last-child .append button");
    await page.waitForFunction(() =>
      document.querySelector(".record")?.textContent.includes("Added detail"),
    );
    await fits();
    for (const [route, heading] of [
      ["#/executive/reports", "Reports"],
      ["#/executive/defects", "Defects"],
      ["#/executive/integrations", "Integration health"],
      ["#/admin/integrations", "Integration health"],
      ["#/admin/audit", "Audit log"],
    ]) {
      await page.goto(pathToFileURL("dist-demo/preview.html").href + route);
      await page.waitForFunction(
        (h) => document.querySelector("h1")?.textContent === h,
        {},
        heading,
      );
      await fits();
    }
    assert.deepEqual(errors, []);
  },
);
