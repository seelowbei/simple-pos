#!/usr/bin/env node
// The hook supplements file permissions and only checks paths and commands it can parse.

import { basename } from "node:path";
import { pathToFileURL } from "node:url";

const SECRET_NAME = /^(?:\.(?:env|dev\.vars)(?:\..+)?|.+\.key|.+\.pem)$/;
// Require a path boundary so property accesses such as process.env.FOO stay allowed.
const SECRET_IN_SHELL =
  /(?:^|[^\w.$-])((?:[\w./-]*\/)?(?:\.(?:env|dev\.vars)(?:\.[\w.-]*)?|[\w.-]+\.key|[\w.-]+\.pem))(?=$|[^\w.-])/g;
const SECRET_VAR = String.raw`\w+_(?:TOKEN|SECRET|KEY|PASSWORD)`;
const SECRET_COMMANDS = [
  [new RegExp(String.raw`\$\{?${SECRET_VAR}\b`), "a secret environment variable"],
  [new RegExp(String.raw`\bprintenv\b[^\n;&|]*\b${SECRET_VAR}\b`), "a secret environment variable"],
];

const GLOB_PROBES = ["private.key", "private.pem", ".env", ".env.local", ".env.production", ".dev.vars", ".dev.vars.production"];

function globToRegExp(glob) {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const ch = glob[i];
    if (ch === "*") re += "[^/]*";
    else if (ch === "?") re += "[^/]";
    else if (ch === "[") {
      const end = glob.indexOf("]", i + 1);
      if (end < 0) re += "\\[";
      else {
        re += `[${glob.slice(i + 1, end).replace(/^!/, "^").replace(/\\/g, "\\\\")}]`;
        i = end;
      }
    } else if (ch === "{") {
      const end = glob.indexOf("}", i + 1);
      if (end < 0) re += "\\{";
      else {
        re += `(?:${glob.slice(i + 1, end).split(",").map((p) => p.replace(/[.+^$()|\\]/g, "\\$&")).join("|")})`;
        i = end;
      }
    } else re += ch.replace(/[.+^$()|\\]/g, "\\$&");
  }
  return new RegExp(`^${re}$`);
}

export function secretGlob(cmd) {
  for (const raw of cmd.split(/[\s;&|()<>]+/)) {
    const word = raw.replace(/['"]/g, "");
    if (!/[*?[{]/.test(word) || isTemplate(word)) continue;
    const name = word.slice(word.lastIndexOf("/") + 1);
    // Blocking a bare wildcard would also block ordinary file listings and searches.
    if (name === "" || /^[.*]+$/.test(name)) continue;
    let re;
    try {
      re = globToRegExp(name);
    } catch {
      continue;
    }
    if (GLOB_PROBES.some((probe) => re.test(probe))) return word;
  }
  return null;
}

const TEMPLATE_SUFFIXES = [".example", ".sample"];
const isTemplate = (name) => TEMPLATE_SUFFIXES.some((s) => name.endsWith(s));
export const isSecretPath = (p) => {
  if (typeof p !== "string" || p === "") return false;
  const name = basename(p);
  return SECRET_NAME.test(name) && !isTemplate(name);
};

const commandText = (c) => (Array.isArray(c) ? c.join(" ") : typeof c === "string" ? c : "");

export function check(tool, input = {}) {
  switch (tool) {
    case "Read":
    case "Edit":
    case "MultiEdit":
    case "Write":
      return isSecretPath(input.file_path) ? input.file_path : null;
    case "NotebookEdit":
      return isSecretPath(input.notebook_path) ? input.notebook_path : null;
    case "Grep": {
      if (isSecretPath(input.path)) return input.path;
      const glob = typeof input.glob === "string" ? input.glob : "";
      return /(?:\.env\b|\.dev\.vars\b|\.key\b|\.pem\b)/.test(glob) && !isTemplate(glob) ? glob : null;
    }
    case "apply_patch": {
      const patch = commandText(input.command);
      for (const m of patch.matchAll(/^\*\*\* (?:(?:Add|Update|Delete) File|Move to): (.+)$/gm)) {
        const target = m[1].trim();
        if (isSecretPath(target)) return target;
      }
      return null;
    }
    case "Bash": {
      const cmd = commandText(input.command);
      for (const [pattern, label] of SECRET_COMMANDS) if (pattern.test(cmd)) return label;
      for (const text of [cmd, cmd.replace(/['"\\]/g, "")]) {
        for (const m of text.matchAll(SECRET_IN_SHELL)) {
          if (!isTemplate(m[1])) return m[1];
        }
      }
      return secretGlob(cmd);
    }
    default:
      return null;
  }
}

async function main() {
  let raw = "";
  for await (const chunk of process.stdin) raw += chunk;
  let payload;
  try {
    payload = JSON.parse(raw);
  } catch {
    return;
  }
  const hit = check(payload.tool_name, payload.tool_input ?? {});
  if (!hit) return;
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "deny",
        permissionDecisionReason:
          `Blocked: ${payload.tool_name} touches a secret (${hit}). ` +
          "Agents must not read, write or print .dev.vars, .env, *.key or *.pem files; ask the user to do it.",
      },
    }),
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
