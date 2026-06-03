const { spawnSync } = require("node:child_process");

const iterations = Math.max(1, Number(process.env.QA_LOOP_MAX || 3));
const includeBrowser = process.env.QA_SKIP_BROWSER !== "1";

function run(command, args) {
  const result = spawnSync(command, args, {
    stdio: "inherit",
    shell: process.platform === "win32",
  });
  return result.status === 0;
}

for (let index = 1; index <= iterations; index += 1) {
  console.log(`\nQA loop ${index}/${iterations}`);
  if (!run("npm", ["run", "qa"])) process.exit(1);
  if (includeBrowser && !run("npm", ["run", "qa:browser"])) process.exit(1);
}

console.log(`\nQA loop passed ${iterations}/${iterations}.`);
