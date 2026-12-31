// Outbound adapter: CredentialsPort over environment variables and shared
// AWS config/credentials file existence. No secret value is read or returned.

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

export interface CredentialFiles {
  exists: (path: string) => boolean;
  home: () => string;
}

const REAL_CREDENTIAL_FILES: CredentialFiles = {
  exists: fs.existsSync,
  home: os.homedir,
};

function sharedFilePath(
  env: Record<string, string | undefined>,
  key: string,
  home: string,
  name: string,
): string {
  const override = env[key];
  return override !== undefined && override !== ""
    ? override
    : path.join(home, ".aws", name);
}

export function hasAwsCredentials(
  env: Record<string, string | undefined>,
  files: CredentialFiles = REAL_CREDENTIAL_FILES,
): boolean {
  const accessKey = env["AWS_ACCESS_KEY_ID"];
  const secretKey = env["AWS_SECRET_ACCESS_KEY"];
  if (
    accessKey !== undefined &&
    accessKey !== "" &&
    secretKey !== undefined &&
    secretKey !== ""
  ) {
    return true;
  }
  for (const key of [
    "AWS_PROFILE",
    "AWS_CONTAINER_CREDENTIALS_FULL_URI",
    "AWS_CONTAINER_CREDENTIALS_RELATIVE_URI",
  ]) {
    if (env[key] !== undefined && env[key] !== "") {
      return true;
    }
  }
  // Shared config/credentials files count by existence only: no contents
  // are read and no SDK or network call is made.
  const home = files.home();
  return (
    files.exists(sharedFilePath(env, "AWS_CONFIG_FILE", home, "config")) ||
    files.exists(
      sharedFilePath(env, "AWS_SHARED_CREDENTIALS_FILE", home, "credentials"),
    )
  );
}
