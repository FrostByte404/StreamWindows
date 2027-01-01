# StreamWindows · official plugin readiness

StreamWindows ships as an independent Windows user plugin. This checklist is for a possible upstream proposal. Publishing a [StreamWindows release](https://github.com/FrostByte404/StreamWindows/releases/latest) or syncing the [plugin repository](https://github.com/FrostByte404/StreamWindows-Plugin) does not submit it to either client.

Users looking for installation instructions should start with [setup](docs/setup.md). For an upstream discussion, bring the [compatibility results and known limitations](docs/compatibility.md#what-the-checks-cover).

## Decide whether to pursue inclusion

The author of [Vencord PR 3890](https://github.com/Vendicated/Vencord/pull/3890#issuecomment-4443604034) closed it after Discord introduced native popouts. The useful distinction to demonstrate is organizing several watched shares across displays, saving their positions and recovering a layout with one action. [Equicord PR 1196](https://github.com/Equicord/Equicord/pull/1196) deals with in-app picture-in-picture sizing.

- [ ] Recheck current plugins, open and closed proposals, and rejected requests. Public GitHub searches do not cover private Discord discussions.
- [ ] For Vencord, review the [contribution rules](https://github.com/Vendicated/Vencord/blob/main/CONTRIBUTING.md), [plugin setup](https://docs.vencord.dev/plugins/) and [submission guide](https://docs.vencord.dev/plugins/submission/). Confirm broad usefulness and the target branch with maintainers before preparing a patch.
- [ ] For Equicord, [join the community](https://equicord.org/discord), search the [plugin request tracker](https://discord.com/channels/1173279886065029291/1419347113745059961) and discuss the use case. Check the [contribution rules](https://github.com/Equicord/Equicord/blob/main/CONTRIBUTING.md) and the [plugin submission guide](https://docs.equicord.org/plugins/submission/). The plugin guide targets `dev`. Confirm the branch if the two guides differ.
- [ ] Confirm authorship requirements before adapting any code. Codex generated substantial portions of the plugin, installer, tests and documentation. Claude Code assisted with review. Read both projects’ current AI policies and the [Equicord checklist](https://github.com/Equicord/Equicord/blob/dev/.github/pull_request_template.md). Disclose the tools and extent of assistance, check commit trailer guidance and personally review every change. Do not claim personal authorship of generated work or submit generated issue or pull request text.

## Engineering changes for a potential first contribution

- [ ] Develop in a separate fork and topic branch of each target. Keep the independent installer, platform bootstrap scripts, binaries and user data out of the upstream changes.
- [ ] Begin with arranging existing popouts and saved layouts. Leave experimental stream audio, window recovery and nonessential automation out of the first review.
- [x] Keep portal creation and cleanup in React. The regression suite checks all plugin source modules for direct element edits and exercises controls removed by Discord.
- [ ] Review the remaining integration points with maintainers. Both projects prohibit raw DOM manipulation. StreamWindows still finds the app mount, measures videos and title bars, targets Discord classes in CSS and registers window events. Verify the portal and styling approach is acceptable. Review how each root follows a video when Discord replaces its host.
- [ ] Register the real contributor in the target project. Verify settings, localization, documentation and styling against the target branch. The independent user plugin retains its inline metadata for compatibility.
- [ ] Run the target checkout’s formatting, lint, TypeScript and desktop build scripts. Read the current [Vencord scripts](https://github.com/Vendicated/Vencord/blob/main/package.json) or [Equicord scripts](https://github.com/Equicord/Equicord/blob/dev/package.json) before choosing commands. Our [client builds and hosted simulator](docs/development.md#run-simulated-calls-on-github) check the user plugin distribution separately.
- [ ] Repeat the relevant [live checks](native/TESTING.md#windows-and-equicord-regression-checks) on both clients. Include a share and webcam from one participant, multiple shares, physical dragging, pinning, mixed display scaling and shutdown. State which cases remain untested. Obtain consent for any demo and use fictional content.
- [ ] Write your own concise PR description and disclose the extent of AI assistance. Follow the current PR template and respond to maintainer feedback. Acceptance is up to the maintainers.

## Check a local Equicord port

Use a fresh Equicord `dev` checkout without another StreamWindows copy. Register your public contributor name and Discord user ID in `EquicordDevs` in `src/utils/constants.ts`. Use the property name as `REGISTERED_KEY`. The export checks its syntax. Equicord checks registry membership during type checking and metadata generation.

Run from StreamWindows with Node 24. Replace the example checkout path and key. The parent directory must already exist. The exporter refuses to overwrite an existing folder.

```powershell
node scripts/equicord.mjs C:\work\Equicord\src\equicordplugins REGISTERED_KEY
```

This creates `streamWindows.discordDesktop` from `plugin-files.txt` with Equicord headers and a registry reference. Keep the independent plugin folder named `streamWindows` for the installer and user-plugin sync. Both distributions skip startup outside desktop Discord and on known non-Windows platforms.

From the isolated Equicord checkout, include all generated files in the Git index for the patch and internationalization checks. Run the following commands with the client’s pinned pnpm and dependencies installed.

```powershell
git add -N -- src/equicordplugins/streamWindows.discordDesktop
pnpm exec oxlint src/equicordplugins/streamWindows.discordDesktop
pnpm test
pnpm buildWeb
```

Review all changes because `pnpm test` runs automatic lint fixes. Confirm the generated plugin metadata lists the intended author and `discordDesktop`. Verify that the browser bundles exclude the StreamWindows renderer. A fictional registry entry is suitable only for a disposable test checkout. Keep it out of any submission.
