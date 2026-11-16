import { MavenCoordinate } from "../types.js";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

const DEFAULT_LOCAL_REPOSITORY = path.join(os.homedir(), ".m2", "repository");
const USER_SETTINGS_PATH = path.join(os.homedir(), ".m2", "settings.xml");

function expandMavenPath(rawPath: string): string {
  return rawPath
    .trim()
    .replace(/^~(?=$|[\\/])/, os.homedir())
    .replace(/\$\{user\.home\}/g, os.homedir())
    .replace(/\$\{env\.HOME\}/g, process.env.HOME ?? os.homedir());
}

export function extractLocalRepositoryPath(settings: string): string | null {
  const uncommentedSettings = settings.replace(/<!--[\s\S]*?-->/g, "");
  const match = uncommentedSettings.match(
    /<localRepository>\s*([^<]+?)\s*<\/localRepository>/
  );

  return match ? match[1].trim() : null;
}

function resolveLocalRepository(): string {
  try {
    if (!fs.existsSync(USER_SETTINGS_PATH)) {
      return DEFAULT_LOCAL_REPOSITORY;
    }

    const settings = fs.readFileSync(USER_SETTINGS_PATH, "utf-8");
    const localRepository = extractLocalRepositoryPath(settings);
    if (!localRepository) {
      return DEFAULT_LOCAL_REPOSITORY;
    }

    return expandMavenPath(localRepository);
  } catch {
    return DEFAULT_LOCAL_REPOSITORY;
  }
}

const LOCAL_REPOSITORY = resolveLocalRepository();

type MavenInvocation = {
  command: string;
  args: string[];
};

type MavenArgOptions = {
  localRepository?: string;
  settingsPath?: string | null;
};

function getClassifierJarFileName(
  coord: MavenCoordinate,
  classifier: string
): string {
  return `${coord.artifactId}-${coord.version}-${classifier}.jar`;
}

/** 获取某个 Maven 坐标对应分类器 JAR 在本地 Maven 仓库中的路径 */
export function getClassifierJarPath(
  coord: MavenCoordinate,
  classifier: string
): string {
  const groupPath = coord.groupId.replace(/\./g, "/");
  return path.join(
    LOCAL_REPOSITORY,
    groupPath,
    coord.artifactId,
    coord.version,
    getClassifierJarFileName(coord, classifier)
  );
}

/** 获取某个 Maven 坐标对应的 JavaDoc JAR 在本地 Maven 仓库中的路径 */
export function getJarPath(coord: MavenCoordinate): string {
  return getClassifierJarPath(coord, "javadoc");
}

/** 检查 JAR 是否已存在于本地 Maven 仓库 */
export function isCached(coord: MavenCoordinate): boolean {
  return fs.existsSync(getJarPath(coord));
}

function isClassifierCached(
  coord: MavenCoordinate,
  classifier: string
): boolean {
  return fs.existsSync(getClassifierJarPath(coord, classifier));
}

export function getMavenInvocation(
  args: string[],
  platform: NodeJS.Platform = process.platform
): MavenInvocation {
  if (platform === "win32") {
    return {
      command: "cmd.exe",
      args: ["/d", "/s", "/c", "mvn", ...args],
    };
  }

  return {
    command: "mvn",
    args,
  };
}

export function buildMavenArgs(
  args: string[],
  options: MavenArgOptions = {}
): string[] {
  const finalArgs: string[] = [];

  if (options.settingsPath) {
    finalArgs.push("-s", options.settingsPath);
  }

  if (options.localRepository) {
    finalArgs.push(`-Dmaven.repo.local=${options.localRepository}`);
  }

  finalArgs.push(...args);

  return finalArgs;
}

export function formatProcessError(error: unknown): string {
  if (!(error instanceof Error)) {
    return String(error);
  }

  const details = [error.message.trim()];
  const stdout =
    "stdout" in error && typeof error.stdout === "string"
      ? error.stdout.trim()
      : "";
  const stderr =
    "stderr" in error && typeof error.stderr === "string"
      ? error.stderr.trim()
      : "";

  if (stdout) {
    details.push("stdout:", stdout);
  }

  if (stderr) {
    details.push("stderr:", stderr);
  }

  return details.join("\n");
}

/** 通过 mvn 命令将指定 classifier 的 JAR 下载到本地 Maven 仓库 */
async function downloadViaMaven(
  coord: MavenCoordinate,
  classifier: string
): Promise<void> {
  const artifact = `${coord.groupId}:${coord.artifactId}:${coord.version}:jar:${classifier}`;
  const settingsPath = fs.existsSync(USER_SETTINGS_PATH)
    ? USER_SETTINGS_PATH
    : null;
  const invocation = getMavenInvocation(
    buildMavenArgs(
      [
        "-B",
        "-q",
        "dependency:get",
        `-Dartifact=${artifact}`,
        "-Dtransitive=false",
      ],
      {
        localRepository: LOCAL_REPOSITORY,
        settingsPath,
      }
    )
  );

  await execFileAsync(invocation.command, invocation.args, {
    maxBuffer: 10 * 1024 * 1024,
  });
}

function readExecOutput(value: unknown): string {
  if (typeof value === "string") return value;
  if (Buffer.isBuffer(value)) return value.toString("utf-8");
  return "";
}

function truncateMessage(text: string, maxLength = 320): string {
  return text.length <= maxLength
    ? text
    : `${text.slice(0, maxLength - 1)}…`;
}

const GENERIC_MAVEN_FAILURE = "Maven exited with a non-zero status.";

/** 把 Maven 的完整输出压缩成一句可读的失败原因，避免把几 KB 日志倒给调用方。 */
export function summarizeMavenFailure(error: unknown): string {
  if (error && typeof error === "object") {
    const execError = error as {
      code?: string | number;
      stdout?: unknown;
      stderr?: unknown;
    };

    if (execError.code === "ENOENT") {
      return "Maven executable 'mvn' was not found on PATH.";
    }

    const output = `${readExecOutput(execError.stderr)}\n${readExecOutput(execError.stdout)}`;
    const lines = output
      .split(/\r?\n/)
      .map((line) => line.replace(/^\[(?:ERROR|WARNING|INFO)\]\s*/, "").trim())
      .filter(Boolean);

    const extractors: Array<(line: string) => string | undefined> = [
      (line) => {
        const match = /Could not find artifact (\S+)/i.exec(line);
        return match ? `Could not find artifact ${match[1]}.` : undefined;
      },
      (line) => {
        const match = /Could not transfer artifact (\S+)/i.exec(line);
        return match ? `Could not transfer artifact ${match[1]}.` : undefined;
      },
      (line) => {
        const match = /The following artifacts could not be resolved:\s*(\S+)/i.exec(line);
        return match ? `Could not resolve artifact ${match[1]}.` : undefined;
      },
      (line) => {
        const match = /Could not resolve (\S+)/i.exec(line);
        return match ? `Could not resolve ${match[1]}.` : undefined;
      },
      (line) => {
        const match = /Unknown host (\S+)/i.exec(line);
        return match ? `Unknown Maven repository host ${match[1]}.` : undefined;
      },
      (line) =>
        /Connect(?:ion)? timed out/i.test(line)
          ? "Connection to the Maven repository timed out."
          : undefined,
      (line) =>
        /No such file or directory/i.test(line)
          ? "Maven reported a missing file or directory."
          : undefined,
      (line) =>
        /Couldn't download artifact/i.test(line)
          ? "Maven could not download the artifact."
          : undefined,
    ];

    for (const line of lines) {
      for (const extractReason of extractors) {
        const reason = extractReason(line);
        if (reason) {
          return truncateMessage(reason, 240);
        }
      }
    }

    const errorLine = lines
      .filter((line) => /\b(?:error|failed|failure|could not|unable to)\b/i.test(line))
      .pop();
    if (errorLine) {
      return truncateMessage(errorLine);
    }
  }

  if (error instanceof Error) {
    const firstLine = error.message.split(/\r?\n/)[0]?.trim();
    if (firstLine && !/^Command failed:/i.test(firstLine)) {
      return truncateMessage(firstLine);
    }
  }

  return GENERIC_MAVEN_FAILURE;
}

/**
 * 优先使用压缩后的一句话原因；当无法从输出里提取任何线索时，
 * 退回 formatProcessError 附上 Maven 的原始 stdout/stderr，避免丢失诊断信息。
 */
function describeMavenFailure(error: unknown): string {
  const summary = summarizeMavenFailure(error);
  return summary === GENERIC_MAVEN_FAILURE
    ? formatProcessError(error)
    : summary;
}

/** 确保指定 classifier 的 JAR 已存在于本地 Maven 仓库。返回 JAR 文件路径。 */
export async function ensureClassifierJar(
  coord: MavenCoordinate,
  classifier: string
): Promise<string> {
  const jarPath = getClassifierJarPath(coord, classifier);

  if (isClassifierCached(coord, classifier)) {
    return jarPath;
  }

  try {
    await downloadViaMaven(coord, classifier);
  } catch (mvnError) {
    throw new Error(
      `Could not resolve the ${classifier} JAR for ${coord.groupId}:${coord.artifactId}:${coord.version}. ` +
        `${describeMavenFailure(mvnError)} ` +
        `The artifact or its '${classifier}' classifier may not exist. ` +
        `Local repository: ${LOCAL_REPOSITORY}.`
    );
  }

  if (!fs.existsSync(jarPath)) {
    throw new Error(
      `Resolved ${classifier} jar for ${coord.groupId}:${coord.artifactId}:${coord.version}, ` +
        `but no JAR was found in local Maven repository: ${jarPath}.`
    );
  }

  return jarPath;
}

/** 确保 JavaDoc JAR 已存在于本地 Maven 仓库。返回 JAR 文件路径。 */
export async function ensureJar(coord: MavenCoordinate): Promise<string> {
  return ensureClassifierJar(coord, "javadoc");
}

/** 确保 sources JAR 已存在于本地 Maven 仓库。返回 JAR 文件路径。 */
export async function ensureSourceJar(coord: MavenCoordinate): Promise<string> {
  return ensureClassifierJar(coord, "sources");
}
