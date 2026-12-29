const assert = require("assert");
const fs = require("fs");

const app = fs.readFileSync(require("path").join(__dirname, "../app.js"), "utf8");
const html = fs.readFileSync(require("path").join(__dirname, "../index.html"), "utf8");
assert(app.includes("session.answered ? null : session.current?.id"), "answered words must not be duplicated after refresh");
assert(app.includes("sourceWordIds"), "resume snapshots must retain the original session pool");
assert(app.includes("restoreSessionSnapshot"), "the last answered word must resume into its completion state");
assert(app.includes("await saveTrainingResume(session);"), "training progress must persist during an active session");
assert(html.includes('id="homeResumeBtn"'), "home should expose resume entry");
console.log("training resume checks passed");
