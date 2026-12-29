// The token only needs Actions write permission on StreamWindows-Plugin.
const endpoint = "https://api.github.com/repos/FrostByte404/StreamWindows-Plugin/actions/workflows/sync.yml/dispatches";

export async function dispatch(tag, commit, token, request = fetch) {
    if (!/^v\d+\.\d+\.\d+$/.test(tag) || !/^[0-9a-f]{40}$/.test(commit))
        throw Error("Invalid release tag or commit");
    if (!token) throw Error("Set STREAMWINDOWS_SYNC_TOKEN to dispatch the plugin workflow");
    const response = await request(endpoint, {
        method: "POST", redirect: "error", signal: AbortSignal.timeout(30000),
        headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
        body: JSON.stringify({ ref: "main", inputs: { tag, commit } })
    });
    if (![200, 204].includes(response.status))
        throw Error("Plugin sync dispatch failed (HTTP " + response.status + "). Check the scheduled sync.");
}
