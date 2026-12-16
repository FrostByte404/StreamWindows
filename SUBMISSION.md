# StreamWindows · official plugin readiness

Internal planning notes, 16 December 2026. The prototype is a custom plugin. No upstream issue, request or pull request has been sent.

## Decide whether to pursue inclusion

The author of [Vencord PR 3890](https://github.com/Vendicated/Vencord/pull/3890#issuecomment-4443604034) closed it after Discord introduced native popouts. The useful distinction to demonstrate is organizing several watched shares across displays, saving their positions and recovering a layout with one action. [Equicord PR 1196](https://github.com/Equicord/Equicord/pull/1196) deals with in-app picture-in-picture sizing.

- [ ] Recheck current plugins, open and closed proposals, and rejected requests. Public GitHub searches do not cover private Discord discussions.
- [ ] For Vencord, read the [contribution rules](https://github.com/Vendicated/Vencord/blob/main/CONTRIBUTING.md) and [setup guide](https://docs.vencord.dev/plugins/). Confirm broad usefulness with maintainers before preparing an upstream version. The guide recommends the main branch for most contributors.
- [ ] For Equicord, [join the community](https://equicord.org/discord), search the [plugin request tracker](https://discord.com/channels/1173279886065029291/1419347113745059961), and discuss your existing prototype. Open a request if none exists, identify your interest in contributing and wait for feedback. The [submission guide](https://docs.equicord.org/plugins/submission/) specifies dev, while the [repository guide](https://github.com/Equicord/Equicord/blob/main/CONTRIBUTING.md) also mentions main. Use dev unless maintainers direct otherwise.
- [ ] Confirm authorship rules before adapting code. Codex generated substantial portions of the prototype, including the installer, plugin, tests and documentation. Both projects require disclosure and human understanding. Consult each repository's current AI policy and commit trailer requirements. The [Equicord checklist](https://github.com/Equicord/Equicord/blob/dev/.github/pull_request_template.md) requires personal authorship. Do not submit a generated PR or attest to authorship you cannot claim. Ask maintainers how the prototype may be used before proceeding.

## Engineering changes for a potential first contribution

- [ ] Develop in a separate fork and topic branch of each target. Keep the independent installer, platform bootstrap scripts, binaries and user data out of the upstream changes.
- [ ] Begin with arranging existing popouts and saved layouts. Leave experimental stream audio, window recovery and nonessential automation out of the first review.
- [x] Remove manual element creation and deletion from the preview. The manager uses a React modal, the launcher uses ServerListAPI and React portals render controls and scoped styles in existing stream windows.
- [ ] Review the remaining integration points with maintainers. Both projects prohibit raw DOM manipulation. The preview still finds the app mount, measures videos and title bars, targets Discord classes in CSS and registers window events. Verify the portal and styling approach is acceptable. Check if a supported popout component can host controls independently of the server list.
- [ ] Follow the target tree's official plugin folder, source headers, author registry, settings, localization, README and styling conventions. Replace the local 0n placeholder with a genuine contributor entry. Keep code reviewable and understand every store, action and cleanup path.
- [ ] Run formatting, lint, type and desktop build checks against each target checkout. Current scripts include pnpm lint, pnpm fmt:check, pnpm build, plus pnpm test:ts on Vencord and pnpm testTsc on Equicord. Check package.json for changes.
- [ ] Verify on real Discord calls with one and multiple shares. Check stop/disable cleanup, native fullscreen, reconnects, monitor removal, mixed scaling, saved positions and keyboard conflicts. Document tested client versions and attach a demo with consent, using non-sensitive test content.
- [ ] Write your own concise PR description and disclose the extent of AI assistance. Follow the current PR template and respond to maintainer feedback. Acceptance is up to the maintainers.
