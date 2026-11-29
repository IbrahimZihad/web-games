import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseEnv } from "node:util";

const root = resolve(import.meta.dirname, "..");
const mysql = "C:/Program Files/MySQL/MySQL Server 8.0/bin/mysql.exe";
const dataDir = resolve(root, ".runtime/mysql/data");
const envPath = resolve(root, ".env");
const repair = process.argv.includes("--repair");

if (!existsSync(resolve(dataDir, "mysql"))) {
  throw new Error("Initialize the isolated MySQL data directory first.");
}

let password;
if (repair) {
  if (!existsSync(envPath)) {
    throw new Error("The existing .env file is required for credential repair.");
  }

  const env = parseEnv(readFileSync(envPath, "utf8"));
  const urls = [env.DATABASE_URL, env.SHADOW_DATABASE_URL].map((value, index) => {
    if (!value) throw new Error("Both database URLs are required for credential repair.");
    let url;
    try {
      url = new URL(value);
    } catch {
      throw new Error("Both local database URLs must be valid URLs.");
    }
    const database = index === 0 ? "/gameportal" : "/gameportal_shadow";
    if (
      url.protocol !== "mysql:" ||
      url.username !== "gameportal" ||
      url.hostname !== "127.0.0.1" ||
      url.port !== "3307" ||
      url.pathname !== database
    ) {
      throw new Error("Credential repair only supports the isolated local gameportal databases.");
    }
    try {
      return decodeURIComponent(url.password);
    } catch {
      throw new Error("The local database URL password encoding is invalid.");
    }
  });

  if (
    urls[0] !== urls[1] ||
    !/^[A-Za-z0-9_@.-]{1,128}$/.test(urls[0])
  ) {
    throw new Error("The existing local database URLs must use the same safe password.");
  }
  password = urls[0];
} else {
  password = randomBytes(24).toString("hex");
}

const sql = [
  "CREATE DATABASE IF NOT EXISTS gameportal CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;",
  "CREATE DATABASE IF NOT EXISTS gameportal_shadow CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;",
  "CREATE USER IF NOT EXISTS 'gameportal'@'127.0.0.1' IDENTIFIED BY '" + password + "';",
  "ALTER USER 'gameportal'@'127.0.0.1' IDENTIFIED BY '" + password + "';",
  "CREATE USER IF NOT EXISTS 'gameportal'@'localhost' IDENTIFIED BY '" + password + "';",
  "ALTER USER 'gameportal'@'localhost' IDENTIFIED BY '" + password + "';",
  "GRANT ALL PRIVILEGES ON gameportal.* TO 'gameportal'@'127.0.0.1';",
  "GRANT ALL PRIVILEGES ON gameportal.* TO 'gameportal'@'localhost';",
  "GRANT ALL PRIVILEGES ON gameportal_shadow.* TO 'gameportal'@'127.0.0.1';",
  "GRANT ALL PRIVILEGES ON gameportal_shadow.* TO 'gameportal'@'localhost';",
  "FLUSH PRIVILEGES;",
].join("\n");

try {
  execFileSync(mysql, ["--protocol=TCP", "-h127.0.0.1", "-P3307", "-uroot"], {
    input: sql,
    stdio: ["pipe", "pipe", "pipe"],
  });
} catch {
  throw new Error("Local database configuration failed. Check that the isolated MySQL server is running.");
}

if (!repair) {
  mkdirSync(resolve(root, ".runtime/mysql/tmp"), { recursive: true });
  writeFileSync(
    envPath,
    [
      `DATABASE_URL="mysql://gameportal:${password}@127.0.0.1:3307/gameportal"`,
      `SHADOW_DATABASE_URL="mysql://gameportal:${password}@127.0.0.1:3307/gameportal_shadow"`,
      `JWT_SECRET="${randomBytes(48).toString("hex")}"`,
      'ADMIN_EMAIL="admin@gameportal.local"',
      'ADMIN_PASSWORD="Admin@12345"',
      'NEXT_PUBLIC_APP_URL="http://localhost:3000"',
      "",
    ].join("\n"),
  );
}

console.log(
  repair
    ? "Local gameportal database credentials repaired; existing .env preserved."
    : "Local gameportal database and .env configured on 127.0.0.1:3307.",
);
