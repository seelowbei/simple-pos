import * as cloudflare from "@pulumi/cloudflare";
import * as pulumi from "@pulumi/pulumi";

const config = new pulumi.Config();
const accountId = config.require("accountId");

// Wrangler deploys the code. A `WorkersScript` here would overwrite the live app on apply.
const worker = new cloudflare.Worker(
  "worker",
  {
    accountId,
    name: config.require("workerName"),
    subdomain: { enabled: false, previewsEnabled: false },
  },
  { protect: true },
);

const database = new cloudflare.D1Database(
  "database",
  { accountId, name: config.require("databaseName"), primaryLocationHint: "apac" },
  { protect: true },
);

const images = new cloudflare.WorkersKvNamespace(
  "images",
  { accountId, title: config.require("imagesNamespaceName") },
  { protect: true },
);

const domain = new cloudflare.WorkersCustomDomain(
  "domain",
  {
    accountId,
    hostname: config.require("hostname"),
    service: worker.name,
    zoneName: config.require("zoneName"),
  },
  { protect: true },
);

export const workerName = worker.name;
export const url = pulumi.interpolate`https://${domain.hostname}`;
export const databaseId = database.uuid;
export const imagesNamespaceId = images.id;
