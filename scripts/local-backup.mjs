#!/usr/bin/env node
/**
 * Free local scheduled backup utility for Siddhi Vinayak Creation ERP.
 * Can be run manually or scheduled via Windows Task Scheduler / cron:
 *   ERP_URL="https://your-site" ERP_USER="admin" ERP_PASSWORD="..." node scripts/local-backup.mjs
 */

import fs from "node:fs/promises";
import path from "node:path";

const baseUrl = (process.env.ERP_URL || "http://localhost:3000").replace(/\/+$/, "");
const userId = process.env.ERP_USER || "admin";
const password = process.env.ERP_PASSWORD;
const outDir = path.resolve(process.cwd(), process.env.BACKUP_OUT_DIR || "./local-backups");

if (!password) {
  console.error("Set ERP_PASSWORD environment variable before running local-backup.mjs");
  process.exit(1);
}

async function run() {
  const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ userId, password }),
  });
  if (!loginRes.ok) {
    throw new Error(`Login failed (${loginRes.status}): ${await loginRes.text()}`);
  }
  const cookie = loginRes.headers.get("set-cookie")?.split(";")[0];
  if (!cookie) throw new Error("No session cookie received");

  const dlRes = await fetch(`${baseUrl}/api/backups?downloadDirect=1`, {
    headers: { Cookie: cookie },
  });
  if (!dlRes.ok) {
    throw new Error(`Backup export failed (${dlRes.status}): ${await dlRes.text()}`);
  }

  const json = await dlRes.text();
  await fs.mkdir(outDir, { recursive: true });
  const stamp = new Date().toISOString().slice(0, 10);
  const filePath = path.join(outDir, `siddhi-vinayak-erp-${stamp}.json`);
  await fs.writeFile(filePath, json, "utf8");
  console.log(`Saved local backup to ${filePath} (${(Buffer.byteLength(json) / 1024).toFixed(1)} KB)`);

  // Logout cleanly
  await fetch(`${baseUrl}/api/auth/logout`, { method: "POST", headers: { Cookie: cookie } }).catch(
    () => {}
  );
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
