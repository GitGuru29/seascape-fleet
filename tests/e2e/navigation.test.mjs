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
