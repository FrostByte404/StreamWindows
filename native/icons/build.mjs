// Regenerate the Windows app icon from the vector source using the browser test tools.
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";

const { chromium } = createRequire(resolve(process.env.STREAMWINDOWS_BROWSER_ROOT || ".", "package.json"))("playwright");
const source = readFileSync(new URL("StreamWindows.svg", import.meta.url));
const sizes = [16, 20, 24, 32, 40, 48, 64, 96, 128, 256];
const directory = Buffer.alloc(6 + 16 * sizes.length);
directory.writeUInt16LE(1, 2);
directory.writeUInt16LE(sizes.length, 4);
const frames = [];
let offset = directory.length;
const browser = await chromium.launch();
try {
    const page = await browser.newPage();
    await page.setContent('<body style="margin:0"><img src="data:image/svg+xml;base64,' + source.toString("base64") + '">');
    const image = page.locator("img");
    for (const [i, size] of sizes.entries()) {
        await image.evaluate((img, px) => { img.width = img.height = px; }, size);
        const png = await image.screenshot({ omitBackground: true });
        const entry = 6 + 16 * i;
        directory[entry] = directory[entry + 1] = size % 256;
        directory.writeUInt16LE(1, entry + 4);
        directory.writeUInt16LE(32, entry + 6);
        directory.writeUInt32LE(png.length, entry + 8);
        directory.writeUInt32LE(offset, entry + 12);
        frames.push(png);
        offset += png.length;
    }
} finally {
    await browser.close();
}
writeFileSync(new URL("StreamWindows.ico", import.meta.url), Buffer.concat([directory, ...frames]));
