import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const repository = "FrostByte404/StreamWindows";
const runners = new Map([["macOS arm64", "macos-26"], ["macOS x86_64", "macos-26-intel"]]);
const unassigned = "The job was not acquired by Runner of type hosted even after multiple attempts";

export function retryableJob(id, get) {
    if (!Number.isSafeInteger(id) || id <= 0) return;
    const path = "actions/runs/" + id;
    const run = get(path);
    if (run.head_repository?.full_name !== repository || run.path !== ".github/workflows/native.yml" ||
        !["feature/standalone-installers", "feature/v1.2.4"].includes(run.head_branch) ||
        run.event !== "push" || run.status !== "completed" || run.conclusion !== "failure" ||
        run.run_attempt !== 1) return;

    // A capacity cancellation skips verification. Do not mask any other failure.
    const { jobs } = get(path + "/attempts/1/jobs");
    const results = new Map(jobs.map(job => [job.name, job.conclusion]));
    if (jobs.length !== 4 || results.get("windows") !== "success" ||
        results.get("Verify packaged downloads") !== "skipped") return;
    const mac = jobs.find(job => job.conclusion === "cancelled");
    if (!mac || !runners.has(mac.name) || mac.status !== "completed" || !Number.isSafeInteger(mac.id) ||
        mac.labels?.length !== 1 || mac.labels[0] !== runners.get(mac.name) ||
        ![0, null].includes(mac.runner_id) || mac.runner_name || mac.steps?.length !== 0) return;
    for (const name of runners.keys()) {
        if (name !== mac.name && results.get(name) !== "success") return;
    }
    const annotations = get("check-runs/" + mac.id + "/annotations");
    if (!annotations.some(item => item.message === unassigned)) return;
    if (get("git/ref/heads/" + run.head_branch).object.sha !== run.head_sha) return;
    return mac.id;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const api = (path, ...args) => execFileSync("gh", ["api", "repos/" + repository + "/" + path, ...args], {
        encoding: "utf8", timeout: 15000
    });
    const job = retryableJob(Number(process.env.RUN_ID), path => JSON.parse(api(path)));
    if (job) {
        console.log("Retrying unassigned Mac job %d and its dependent verification once.", job);
        api("actions/jobs/" + job + "/rerun", "--method", "POST");
    } else {
        console.log("No eligible Mac runner capacity failure.");
    }
}
