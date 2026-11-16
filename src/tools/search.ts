import { z } from "zod";
import { NotFoundError, ToolError } from "../errors.js";
import { readEntry } from "../javadoc/jar-reader.js";
import { parseIndexAllPage, parseSearchIndex } from "../javadoc/parser.js";
import type { MavenCoordinate, SearchResult } from "../types.js";

const DEFAULT_LIMIT = 30;
const MAX_LIMIT = 200;

export const searchSchema = z.object({
  groupId: z.string().describe("Maven Group ID"),
  artifactId: z.string().describe("Maven Artifact ID"),
  version: z.string().describe("Maven version"),
  query: z.string().describe("Search query string"),
  category: z
    .enum(["type", "member", "package"])
    .optional()
    .describe("Filter by category: type, member, or package"),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(MAX_LIMIT)
    .optional()
    .describe(`Maximum number of results to return (default ${DEFAULT_LIMIT}, max ${MAX_LIMIT})`),
  offset: z.coerce
    .number()
    .int()
    .min(0)
    .optional()
    .describe("Number of matching results to skip (default 0)"),
});

type SearchCategory = SearchResult["category"];

const SEARCH_INDEX_FILES: Record<SearchCategory, string> = {
  type: "type-search-index.js",
  member: "member-search-index.js",
  package: "package-search-index.js",
};

const SEARCH_CATEGORIES = Object.keys(SEARCH_INDEX_FILES) as SearchCategory[];

export function matchesSearchResult(
  result: SearchResult,
  query: string
): boolean {
  const queryLower = query.toLowerCase();
  if (result.category === "member") {
    return matchesMemberSearchResult(result, queryLower);
  }

  return buildSearchTexts(result).some((text) => text.toLowerCase().includes(queryLower));
}

export function renderSearchResultLine(result: SearchResult): string {
  const details = [result.qualifiedName, result.description].filter(Boolean);
  return `- [${result.category}] **${result.label}**${details.length > 0 ? ` — ${details.join(" — ")}` : ""}`;
}

function buildSearchTexts(result: SearchResult): string[] {
  const texts = [result.label];

  if (result.category === "type" && result.qualifiedName) {
    texts.push(result.qualifiedName);
  }

  return texts;
}

function matchesMemberSearchResult(
  result: SearchResult,
  queryLower: string
): boolean {
  if (result.label.toLowerCase().includes(queryLower)) {
    return true;
  }

  if (!result.qualifiedName) {
    return false;
  }

  const qualifiedNameLower = result.qualifiedName.toLowerCase();
  const memberName = result.label.split("(")[0];

  if (
    !queryLower.startsWith(`${qualifiedNameLower}.`) &&
    !queryLower.startsWith(`${qualifiedNameLower}#`)
  ) {
    return false;
  }

  const references = [
    `${result.qualifiedName}.${memberName}`,
    `${result.qualifiedName}#${memberName}`,
    `${result.qualifiedName}.${result.label}`,
    `${result.qualifiedName}#${result.label}`,
  ];

  return references.some((reference) =>
    reference.toLowerCase().includes(queryLower)
  );
}

function dedupeResults(results: SearchResult[]): SearchResult[] {
  const seen = new Set<string>();
  return results.filter((result) => {
    const key = [
      result.category,
      result.qualifiedName ?? "",
      result.label,
      result.url,
    ].join("\u0000");
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

async function loadSearchCatalog(
  coord: MavenCoordinate,
  category: SearchCategory | undefined
): Promise<SearchResult[]> {
  const requestedCategories = category ? [category] : SEARCH_CATEGORIES;
  const results: SearchResult[] = [];
  const unavailableCategories: SearchCategory[] = [];

  for (const requestedCategory of requestedCategories) {
    const content = await readEntry(coord, SEARCH_INDEX_FILES[requestedCategory]);
    if (content === null) {
      unavailableCategories.push(requestedCategory);
      continue;
    }

    const items = parseSearchIndex(content, requestedCategory);
    if (items.length === 0) {
      // 文件存在但无法解析出条目时也走旧版回退，避免静默假阴性。
      unavailableCategories.push(requestedCategory);
      continue;
    }

    results.push(...items);
  }

  if (unavailableCategories.length > 0) {
    const indexAll = await readEntry(coord, "index-all.html");
    if (indexAll === null) {
      const missingFiles = unavailableCategories
        .map((missingCategory) => SEARCH_INDEX_FILES[missingCategory])
        .join(", ");
      throw new ToolError(
        `No usable search index found in the JavaDoc JAR for ${coord.groupId}:${coord.artifactId}:${coord.version}. ` +
          `Missing or unreadable ${missingFiles}, and no index-all.html fallback. ` +
          `The artifact may not publish a searchable JavaDoc JAR.`
      );
    }

    results.push(
      ...parseIndexAllPage(indexAll).filter((result) =>
        unavailableCategories.includes(result.category)
      )
    );
  }

  return dedupeResults(results);
}

export function renderSearchResponse(
  total: number,
  page: SearchResult[],
  offset: number,
  limit: number
): string {
  const start = offset + 1;
  const end = offset + page.length;
  const header =
    offset === 0 && end === total
      ? `Found ${total} result(s):`
      : `Found ${total} result(s); showing ${start}-${end}.`;

  const lines: string[] = [`${header}\n`];
  for (const result of page) {
    lines.push(renderSearchResultLine(result));
  }

  if (end < total) {
    lines.push(
      `\nMore results available. Use --offset ${end} --limit ${limit} to continue.`
    );
  }

  return lines.join("\n");
}

export async function search(
  params: z.infer<typeof searchSchema>
): Promise<string> {
  const coord: MavenCoordinate = params;
  const offset = params.offset ?? 0;
  const limit = params.limit ?? DEFAULT_LIMIT;

  const results = await loadSearchCatalog(coord, params.category);
  const matches = results.filter((result) =>
    matchesSearchResult(result, params.query)
  );

  if (matches.length === 0) {
    throw new NotFoundError(`No results found for '${params.query}'.`);
  }

  const page = matches.slice(offset, offset + limit);
  if (page.length === 0) {
    throw new NotFoundError(
      `No results found at offset ${offset}; only ${matches.length} result(s) matched '${params.query}'.`
    );
  }

  return renderSearchResponse(matches.length, page, offset, limit);
}
