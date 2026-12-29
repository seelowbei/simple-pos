// Runs the program against Pulumi mocks, once per stack. Nothing reaches Cloudflare or Pulumi Cloud.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const path = (file) => fileURLToPath(new URL(file, import.meta.url));
const read = (file) => readFileSync(path(file), "utf8");

const stackConfig = (stack) =>
  Object.fromEntries(
    [...read(`Pulumi.${stack}.yaml`).matchAll(/^ {2}(simple-pos:\w+): (\S+)$/gm)].map((m) => [
      m[1],
      m[2],
    ]),
  );

const wrangler = ts.parseConfigFileTextToJson("wrangler.jsonc", read("../api/wrangler.jsonc"));

const CHILD = `
const pulumi = require("@pulumi/pulumi");
const { stack, config } = JSON.parse(process.env.TEST_INPUT);
const resources = {};
const protectedNames = new Set();
pulumi.runtime.setMocks(
  {
    newResource: (a) => {
      if (a.type !== "pulumi:pulumi:Stack") resources[a.name] = { type: a.type, inputs: a.inputs };
      return { id: a.name, state: { ...a.inputs, uuid: a.name + "-uuid" } };
    },
    call: (a) => a.inputs,
  },
  "simple-pos",
  stack,
);
pulumi.runtime.setAllConfig(config);
(async () => {
  let program;
  await pulumi.runtime.runInPulumiStack(async () => {
    pulumi.runtime.registerStackTransformation(({ name, opts }) => {
      if (opts.protect === true) protectedNames.add(name);
    });
    program = await import("./index.ts");
  });
  const outputs = {};
  for (const key of ["workerName", "url", "databaseId", "imagesNamespaceId"]) {
    outputs[key] = await new Promise((resolve) => program[key].apply(resolve));
  }
  await pulumi.runtime.disconnect();
  for (const name in resources) resources[name].protect = protectedNames.has(name);
  console.log(JSON.stringify({ resources, outputs }));
})().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
`;

const run = (stack, config = stackConfig(stack)) =>
  spawnSync(process.execPath, ["-e", CHILD], {
    cwd: path("."),
    encoding: "utf8",
    env: { PATH: process.env.PATH, TEST_INPUT: JSON.stringify({ stack, config }) },
  });

const expected = {
  staging: { name: "simple-pos-staging", hostname: "pos-staging.cellow.space" },
  production: { name: "simple-pos-production", hostname: "pos.cellow.space" },
};

describe("infra", () => {
  for (const [stack, { name, hostname }] of Object.entries(expected)) {
    it(`${stack} creates only its protected Worker, database, image store and domain`, () => {
      const accountId = stackConfig(stack)["simple-pos:accountId"];
      const out = run(stack);
      assert.equal(out.status, 0, out.stderr);
      const { resources, outputs } = JSON.parse(out.stdout);
      assert.deepEqual(resources, {
        worker: {
          type: "cloudflare:index/worker:Worker",
          inputs: { accountId, name, subdomain: { enabled: false, previewsEnabled: false } },
          protect: true,
        },
        database: {
          type: "cloudflare:index/d1Database:D1Database",
          inputs: { accountId, name, primaryLocationHint: "apac" },
          protect: true,
        },
        images: {
          type: "cloudflare:index/workersKvNamespace:WorkersKvNamespace",
          inputs: { accountId, title: `${name}-images` },
          protect: true,
        },
        domain: {
          type: "cloudflare:index/workersCustomDomain:WorkersCustomDomain",
          inputs: { accountId, hostname, service: name, zoneName: "cellow.space" },
          protect: true,
        },
      });
      assert.deepEqual(outputs, {
        workerName: name,
        url: `https://${hostname}`,
        databaseId: "database-uuid",
        imagesNamespaceId: "images",
      });
    });

    it(`${stack} config holds only the expected settings`, () => {
      const keys = [
        "accountId",
        "databaseName",
        "hostname",
        "imagesNamespaceName",
        "workerName",
        "zoneName",
      ];
      assert.equal(read(`Pulumi.${stack}.yaml`).trim().split("\n").length, keys.length + 1);
      assert.deepEqual(
        Object.keys(stackConfig(stack)).sort(),
        keys.map((key) => `simple-pos:${key}`),
      );
    });

    it(`${stack} matches wrangler.jsonc`, () => {
      const env = wrangler.config.env[stack];
      assert.equal(env.name ?? `${wrangler.config.name}-${stack}`, name);
      assert.equal(env.vars.ENVIRONMENT, stack);
      assert.equal(env.vars.APP_ORIGIN, `https://${hostname}`);
      for (const database of env.d1_databases ?? []) assert.equal(database.database_name, name);
    });
  }

  it("wrangler.jsonc binds a separate image store in each environment", () => {
    const { staging, production } = wrangler.config.env;
    const stores = [wrangler.config, staging, production].map((env) => env.kv_namespaces);
    for (const store of stores)
      assert.deepEqual(
        store.map((kv) => kv.binding),
        ["IMAGES"],
      );
    assert.equal(new Set(stores.map(([kv]) => kv.id)).size, 3);
    for (const [kv] of stores.slice(1)) assert.match(kv.id, /^[0-9a-f]{32}$/);
  });

  it("wrangler.jsonc parses and sets no routes", () => {
    assert.equal(wrangler.error, undefined);
    for (const env of [wrangler.config, ...Object.values(wrangler.config.env)]) {
      assert.equal(env.route, undefined);
      assert.equal(env.routes, undefined);
    }
  });

  it("uses one valid account ID for both stacks", () => {
    const [staging, production] = ["staging", "production"].map(
      (stack) => stackConfig(stack)["simple-pos:accountId"],
    );
    assert.match(staging, /^[0-9a-f]{32}$/);
    assert.equal(production, staging);
  });

  it("refuses a missing setting", () => assert.match(run("staging", {}).stderr, /accountId/));
});
