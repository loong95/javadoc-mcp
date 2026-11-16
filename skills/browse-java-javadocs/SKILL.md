---
name: browse-java-javadocs
description: Inspect external Java and JVM library APIs through the javadoc-cli shell command using Maven coordinates. Use when Codex needs authoritative JavaDoc instead of guessing, especially for tasks like finding the right package or class, checking method overloads, reading parameter or return documentation, confirming exceptions or deprecations, comparing APIs across versions, or answering questions about libraries such as Spring, Apache Commons, Netty, Guava, Jakarta, or any dependency published with JavaDoc JARs.
---

# Browse Java Javadocs

## Overview

Use `javadoc-cli` to read published JavaDoc from Maven artifacts without relying on memory. Prefer this skill when the question is about an external dependency API and the answer depends on exact signatures, overloads, deprecations, return values, thrown exceptions, or package/class discovery.

If `javadoc-cli` is not already on `PATH`, invoke it through npm with `npx -y -p javadoc-mcp javadoc-cli ...`.

## Runtime, Network, and Latency

`javadoc-cli` prefers the local Maven repository, but it is not a purely offline tool:

- If the `-javadoc.jar` is missing from `~/.m2/repository`, the CLI runs `mvn dependency:get` and needs network access. Cold resolution has been observed at 20–60 seconds (24–48s typical; `spring-boot-autoconfigure` took about 34s).
- `get-class` may also resolve the `-sources.jar` when the JavaDoc page lacks author/since/see-also metadata, so the first `get-class` for a coordinate can trigger another Maven download.
- Once the JARs are cached, a CLI call usually takes about 1–3 seconds. Each CLI invocation is a new process and there is no persistent index cache, so the JAR is opened and parsed again every time.
- Allow a longer timeout for the first lookup of a coordinate. Reuse the same coordinates and avoid repeated broad queries in one task.

## Workflow

1. Identify `groupId`, `artifactId`, and `version` before running commands. If the user omits the version, ask for it or clearly state the version you assume.
2. Start broad with `javadoc-cli search` when the user only knows a keyword, class fragment, or member name.
3. Use `javadoc-cli list-packages` when the library surface is unclear and you need package discovery.
4. Use `javadoc-cli list-classes` after you know the package and need the available types.
5. Use `javadoc-cli get-class` to inspect the class signature, inheritance, interfaces, description, and member summaries.
6. Use `javadoc-cli get-member` for method or field detail after you know the class and member name.
7. Summarize the result in plain language, separating documented facts from your own inference.

## Tool Selection

### `javadoc-cli search`

Use first when the target is fuzzy.

- Good for: “find retry-related packages”, “where is `StringUtils`”, “which member is named `timeout`”, “find `org.foo.Bar.baz`”.
- `category` is optional; omit it to search types, members, and packages together.
- Works with both modern `type/member/package-search-index.js` layouts and classic Java 8 `index-all.html` layouts.
- Search matches indexed names, not JavaDoc prose. It does not search description text.
- Use `category="type"` (CLI: `--category type`) to narrow to indexed types such as classes, interfaces, enums, annotations, exceptions, and records.
- Type results include the fully qualified class name, and type queries can match either the simple name or the fully qualified class name.
- Use `category="member"` (CLI: `--category member`) when the user asks about a method name but not the declaring type.
- Member results include the declaring class, and member queries can match a simple member name or a fully qualified reference such as `org.example.Foo.bar` or `org.example.Foo#bar`.
- Use `category="package"` (CLI: `--category package`) when exploring an unfamiliar library layout.
- Broad queries such as `get` can return over 1000 results. Use `--limit` (default 30, max 200) and `--offset` (default 0) to page through them. When output is truncated it prints the next offset to use.

### `javadoc-cli list-packages`

Use when you need the package map for an artifact.

- Good for first-pass exploration of a new dependency.
- Useful when `javadoc-cli search` returns too many ambiguous hits.
- The tool reads `element-list` first and falls back to `package-list`, so it works for both newer and older JavaDoc layouts.

### `javadoc-cli list-classes`

Use when the package is known and you need the type list.

- Good for selecting the exact class, interface, enum, annotation, exception, or record in a package.
- Prefer this before `javadoc-cli get-class` if the user gives only a package and a vague type description.

### `javadoc-cli get-class`

Use for the class-level overview.

- Returns the signature, inheritance/interfaces, description, and member summaries.
- Use this before `javadoc-cli get-member` if you need to confirm which overload family or field names exist.
- Use this to orient yourself before explaining how a type is intended to be used.

### `javadoc-cli get-member`

Use for authoritative method or field documentation.

- Returns the detailed JavaDoc for every matching member name in the class.
- Expect multiple sections when the method is overloaded.
- Use this for parameter meanings, return semantics, thrown exceptions, `since`, deprecation notes, and related references.

## Reasoning Pattern

Prefer this drill-down order:

1. `javadoc-cli search` or `javadoc-cli list-packages`
2. `javadoc-cli list-classes`
3. `javadoc-cli get-class`
4. `javadoc-cli get-member`

Do not jump directly to a conclusion from a class or method name alone. Read the JavaDoc first, then explain:

- what is explicitly documented
- what overloads differ by signature or semantics
- what behavior you infer from the documented API shape

## Response Guidelines

- Name the exact artifact coordinates you used.
- Name the exact package, class, and member you inspected.
- Call out overloaded methods explicitly instead of collapsing them into one description.
- Quote signatures or parameter names only as much as needed, then paraphrase.
- If the docs are silent about runtime behavior, say that the JavaDoc does not specify it.
- If you compare versions, run the same lookup flow for each version and describe the delta precisely.

## Failure Handling

All commands return exit code `0` only on success. They return a non-zero exit code (normally `1`) for invalid arguments, an unresolvable coordinate or missing javadoc classifier, a missing class/member/package, a search with no results, or a JavaDoc JAR without a usable search index. Read stderr for the one-line reason; do not treat empty stdout as success. Maven failures are summarized to one short cause instead of the full Maven log.

- If `javadoc-cli list-packages` reports no package list, the artifact may not publish a usable JavaDoc JAR.
- If `javadoc-cli get-class` says the class was not found, fall back to `javadoc-cli search` or `javadoc-cli list-classes` instead of guessing the fully qualified name.
- If `javadoc-cli get-member` says the member was not found, inspect `javadoc-cli get-class` first because the method may have a different name or live in another type.
- If search exits non-zero with no results, try a shorter name, drop `--category`, or use `list-packages`/`list-classes`. If search reports that no search index is available, the JAR may not contain a searchable JavaDoc index.
- If the user asks about project-local code rather than a published dependency, prefer source inspection over this skill.

## Examples

- `javadoc-cli search --group-id org.springframework --artifact-id spring-web --version 6.1.8 --query RestTemplate`
- `javadoc-cli search --group-id org.springframework --artifact-id spring-webflux --version 6.1.8 --query WebClient`
- `javadoc-cli search --group-id org.springframework --artifact-id spring-web --version 5.3.31 --query get --limit 20 --offset 40`
- `javadoc-cli get-member --group-id org.apache.commons --artifact-id commons-lang3 --version 3.14.0 --class-name org.apache.commons.lang3.StringUtils --member-name join`
- `javadoc-cli get-class --group-id com.google.guava --artifact-id guava --version 33.2.1-jre --class-name com.google.common.base.Splitter`
- `javadoc-cli list-packages --group-id io.netty --artifact-id netty-common --version 4.1.118.Final`
