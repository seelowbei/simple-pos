// node --test ".claude/hooks/*.test.mjs"   (also run in CI)
import { spawnSync } from "node:child_process";
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { check } from "./protect-secrets.mjs";

describe("check", () => {
  const blocked = [
    ["Read .dev.vars", "Read", { file_path: "/repo/.dev.vars" }],
    ["Read .dev.vars.production", "Read", { file_path: ".dev.vars.production" }],
    ["Read .env", "Read", { file_path: "/repo/api/.env" }],
    ["Edit .env.local", "Edit", { file_path: "web/.env.local" }],
    ["Write a .pem", "Write", { file_path: "private.pem" }],
    ["Grep inside .dev.vars", "Grep", { path: ".dev.vars" }],
    ["Grep with a .dev.vars glob", "Grep", { glob: "**/.dev.vars" }],
    ["Grep with a .key glob", "Grep", { glob: "**/*.key" }],
    ["cat .dev.vars", "Bash", { command: "cat .dev.vars" }],
    ["cat ./.dev.vars", "Bash", { command: "cat ./.dev.vars" }],
    ["cat .env", "Bash", { command: "cd api && cat .env" }],
    ["argv form", "Bash", { command: ["bash", "-lc", "cat .env.production"] }],
    ["apply_patch on .dev.vars", "apply_patch", { command: "*** Begin Patch\n*** Update File: .dev.vars\n@@\n-A=1\n+A=2\n*** End Patch" }],
    ["a .dev* glob", "Bash", { command: "cat .dev*" }],
    ["a ? glob", "Bash", { command: "cat .dev.var?" }],
    ["a brace glob", "Bash", { command: "cat .dev.{vars,txt}" }],
    ["a char-class glob", "Bash", { command: "cat .dev.[v]ars" }],
    ["a .env* glob", "Bash", { command: "cat api/.env*" }],
    ["find with a *.key name", "Bash", { command: `find . -name "*.key" -exec cat {} +` }],
    ["a quoted-apart file name", "Bash", { command: `cat .dev."va"'rs'` }],
    ["echo $STRIPE_SECRET_KEY", "Bash", { command: "echo $STRIPE_SECRET_KEY" }],
    ["${IP_HASH_KEY}", "Bash", { command: `echo "key=\${IP_HASH_KEY}"` }],
    ["printenv MAILJET_API_KEY", "Bash", { command: "printenv MAILJET_API_KEY" }],
    ["a *_SECRET variable", "Bash", { command: "echo $STRIPE_WEBHOOK_SECRET" }],
  ];
  for (const [name, tool, input] of blocked) {
    it(`blocks ${name}`, () => assert.ok(check(tool, input), name));
  }

  const allowed = [
    ["Read a normal file", "Read", { file_path: "wrangler.jsonc" }],
    ["Read .dev.vars.example", "Read", { file_path: ".dev.vars.example" }],
    ["cat .dev.vars.example", "Bash", { command: "cat .dev.vars.example" }],
    ["Read .env.example", "Read", { file_path: "web/.env.example" }],
    ["process.env in JS", "Bash", { command: "node -e 'console.log(process.env.NODE_ENV)'" }],
    ["git status", "Bash", { command: "git status -sb" }],
    ["pytest", "Bash", { command: "cd api && uv run pytest" }],
    ["the dev server", "Bash", { command: "uv run pywrangler dev" }],
    ["apply_patch to docs mentioning .dev.vars", "apply_patch", { command: "*** Begin Patch\n*** Update File: AGENTS.md\n@@\n+never read .dev.vars\n*** End Patch" }],
    ["other tools", "WebSearch", { query: ".env" }],
    ["the hook test glob", "Bash", { command: `node --test ".claude/hooks/*.test.mjs"` }],
    ["a markdown glob", "Bash", { command: "wc -l docs/spec/*.md" }],
    ["a bare * glob (known gap)", "Bash", { command: "ls api/*" }],
    ["a regex in grep", "Bash", { command: `git log --oneline | grep -E "^(feat|fix).*"` }],
    ["a non-secret env var", "Bash", { command: "echo $HOME" }],
  ];
  for (const [name, tool, input] of allowed) {
    it(`allows ${name}`, () => assert.equal(check(tool, input), null, name));
  }
});

describe("hook script", () => {
  const script = new URL("./protect-secrets.mjs", import.meta.url).pathname;
  const run = (payload) => spawnSync("node", [script], { input: payload, encoding: "utf8" });

  it("denies a secret read with a PreToolUse decision", () => {
    const out = run(JSON.stringify({ tool_name: "Read", tool_input: { file_path: ".dev.vars" } }));
    assert.equal(out.status, 0);
    assert.equal(JSON.parse(out.stdout).hookSpecificOutput.permissionDecision, "deny");
  });

  it("stays silent for allowed calls and bad input", () => {
    assert.equal(run(JSON.stringify({ tool_name: "Read", tool_input: { file_path: "README.md" } })).stdout, "");
    assert.equal(run("not json").stdout, "");
  });
});
