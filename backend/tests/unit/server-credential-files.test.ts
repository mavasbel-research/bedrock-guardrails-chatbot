// Unit: hasAwsCredentials shared-file branches (server/app.ts) with a fake
// existence check and home directory; the last test checks the default
// seam with existence checks only (no file is read). No AWS.
// UC6: credentials from ~/.aws (or the AWS_CONFIG_FILE /
// AWS_SHARED_CREDENTIALS_FILE overrides) count as present.
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import assert from "node:assert/strict";

import { hasAwsCredentials } from "@/server/app";

function files(present: string[]): {
  exists: (path: string) => boolean;
  home: () => string;
  asked: string[];
} {
  const asked: string[] = [];
  return {
    asked,
    home: () => "/home/u",
    exists: (path) => {
      asked.push(path);
      return present.includes(path);
    },
  };
}

test("UC6 unit: default ~/.aws/config alone counts as present", () => {
  const fake = files(["/home/u/.aws/config"]);
  assert.equal(hasAwsCredentials({}, fake), true);
  assert.deepEqual(fake.asked, ["/home/u/.aws/config"]);
});

test("UC6 unit: default ~/.aws/credentials alone counts as present", () => {
  const fake = files(["/home/u/.aws/credentials"]);
  assert.equal(hasAwsCredentials({}, fake), true);
  assert.deepEqual(fake.asked, [
    "/home/u/.aws/config",
    "/home/u/.aws/credentials",
  ]);
});

test("UC6 negative unit: both default files absent counts as absent", () => {
  const fake = files([]);
  assert.equal(hasAwsCredentials({}, fake), false);
  assert.deepEqual(fake.asked, [
    "/home/u/.aws/config",
    "/home/u/.aws/credentials",
  ]);
});

test("UC6 unit: AWS_CONFIG_FILE override present counts as present", () => {
  const fake = files(["/x/config"]);
  assert.equal(hasAwsCredentials({ AWS_CONFIG_FILE: "/x/config" }, fake), true);
  assert.deepEqual(fake.asked, ["/x/config"]);
});

test("UC6 unit: AWS_SHARED_CREDENTIALS_FILE override present counts as present", () => {
  const fake = files(["/x/creds"]);
  assert.equal(
    hasAwsCredentials({ AWS_SHARED_CREDENTIALS_FILE: "/x/creds" }, fake),
    true,
  );
  assert.deepEqual(fake.asked, ["/home/u/.aws/config", "/x/creds"]);
});

test("UC6 negative unit: absent overrides never fall back to home files", () => {
  const fake = files(["/home/u/.aws/config", "/home/u/.aws/credentials"]);
  assert.equal(
    hasAwsCredentials(
      {
        AWS_CONFIG_FILE: "/missing/config",
        AWS_SHARED_CREDENTIALS_FILE: "/missing/creds",
      },
      fake,
    ),
    false,
  );
  assert.deepEqual(fake.asked, ["/missing/config", "/missing/creds"]);
});

test("UC6 unit: empty overrides fall back to the home files", () => {
  const config = files(["/home/u/.aws/config"]);
  assert.equal(hasAwsCredentials({ AWS_CONFIG_FILE: "" }, config), true);
  assert.deepEqual(config.asked, ["/home/u/.aws/config"]);
  const creds = files(["/home/u/.aws/credentials"]);
  assert.equal(
    hasAwsCredentials({ AWS_SHARED_CREDENTIALS_FILE: "" }, creds),
    true,
  );
  assert.deepEqual(creds.asked, [
    "/home/u/.aws/config",
    "/home/u/.aws/credentials",
  ]);
});

test("UC6 unit: env credentials short-circuit before any file check", () => {
  const fake = files([]);
  assert.equal(hasAwsCredentials({ AWS_PROFILE: "dev" }, fake), true);
  assert.deepEqual(fake.asked, []);
});

test("UC6 unit: the default seam uses the real file system", () => {
  assert.equal(
    hasAwsCredentials({
      AWS_CONFIG_FILE: "/nonexistent/opencode-e2e/config",
      AWS_SHARED_CREDENTIALS_FILE: "/nonexistent/opencode-e2e/credentials",
    }),
    false,
  );
  assert.equal(
    hasAwsCredentials({ AWS_CONFIG_FILE: process.cwd() + "/package.json" }),
    true,
  );
  const aws = join(homedir(), ".aws");
  assert.equal(
    hasAwsCredentials({}),
    existsSync(join(aws, "config")) || existsSync(join(aws, "credentials")),
  );
});
