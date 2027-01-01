// Generate an upstream-only copy. The standalone plugin has to load in both
// clients, including Vencord, which does not export EquicordDevs.
import { lstatSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = new URL("../", import.meta.url);
function directory(path) {
    const parent = dirname(path);
    if (path !== parent) directory(parent);
    const stat = lstatSync(path);
    if (stat.isSymbolicLink() || !stat.isDirectory()) throw Error("Use a regular local directory.");
}

function read(path) {
    const file = fileURLToPath(new URL(path, root));
    directory(dirname(file));
    const stat = lstatSync(file);
    if (!stat.isFile() || stat.isSymbolicLink()) throw Error("Expected a regular source file.");
    return readFileSync(file, "utf8");
}

const header = `/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 StreamWindows contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */`;

function replaceOnce(source, match, value) {
    if (source.split(match).length !== 2) throw Error("Review the Equicord export for a changed source template.");
    return source.replace(match, () => value);
}

export function exportEquicord(parent, contributor) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(contributor ?? "") || contributor === "nobody")
        throw Error("Use a registered EquicordDevs key.");
    directory(resolve(parent));
    const names = read("plugin-files.txt").trim().split(/\r?\n/);
    if (!names.includes("index.ts") || new Set(names).size !== names.length ||
        names.some(name => !/^[\w-]+\.(?:tsx?|css)$/.test(name))) throw Error("Invalid plugin manifest.");
    const files = names.map(name => {
        let text = read("streamWindows/" + name);
        if (/\.tsx?$/.test(name)) {
            const license = "// SPDX-License-Identifier: GPL-3.0-or-later";
            if (!text.startsWith(license)) throw Error("Unexpected source header in " + name);
            text = header + "\n\n" + text.slice(license.length).trimStart();
        }
        if (name === "diagnostics.ts")
            text = replaceOnce(text, 'export const releasePage = "https://github.com/FrostByte404/StreamWindows/releases/latest";',
                'export const releasePage = "";');
        if (name === "index.ts") {
            text = replaceOnce(text, 'import definePlugin from "@utils/types";',
                'import { EquicordDevs } from "@utils/constants";\nimport definePlugin from "@utils/types";');
            text = replaceOnce(text, 'authors: [{ name: "StreamWindows", id: 0n }]', "authors: [EquicordDevs." + contributor + "]");
            text = replaceOnce(text, "Userplugin for the Electron Discord desktop client.", "Discord desktop for Windows.");
        }
        return [name, text];
    });
    const output = join(parent, "streamWindows.discordDesktop");
    mkdirSync(output);
    for (const [name, text] of files) writeFileSync(join(output, name), text, { flag: "wx" });
    return output;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
    if (process.argv.length !== 4)
        throw Error("Usage: node scripts/equicord.mjs OUTPUT_PARENT REGISTERED_CONTRIBUTOR_KEY");
    console.log(exportEquicord(resolve(process.argv[2]), process.argv[3]));
}
