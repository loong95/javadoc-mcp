# javadoc-mcp

一个同时提供 MCP 服务和 Shell CLI 的工具，让 AI 助手或终端用户能够通过 Maven 坐标浏览 JavaDoc 文档。

发布记录见 [CHANGELOG.md](./CHANGELOG.md)。

## 功能

提供 5 个 JavaDoc 浏览能力，既可通过 MCP tools 调用，也可通过 CLI 子命令调用：

| Tool | 说明 |
|------|------|
| `list_packages` | 列出库中所有包 |
| `list_classes` | 列出包中的类、接口、枚举、注解、异常、record |
| `get_class` | 获取类概览文档（签名、描述、成员摘要） |
| `get_member` | 获取方法/字段的完整文档（参数、返回值、异常等） |
| `search` | 按关键词搜索类型、成员或包；`category` 可省略，`type/member` 结果会显示完整类名并支持完整限定名查询；兼容新版 search-index 与 JDK 8 的 `index-all.html` 布局，支持 `limit`/`offset` 分页 |

## 运行要求

- Node.js 18+
- Maven (`mvn` 需要在 `PATH` 中可用)

服务会优先读取本地 Maven 仓库中的 JavaDoc JAR；如果缺失，则通过 `mvn dependency:get` 拉取对应的 `-javadoc.jar`。

## 网络与耗时

- 本地 `~/.m2/repository` 没有对应的 `-javadoc.jar` 时，首次查询会调用 Maven 下载，需要网络；冷启动实测约 20–60 秒。
- `get-class` 在 JavaDoc 缺少 author/since/see-also 等信息时，可能还会解析 `-sources.jar`，从而触发额外的 Maven 下载。
- JAR 已缓存后，单次 CLI 调用通常约 1–3 秒。每次 CLI 调用都是新进程，且没有持久化索引缓存，因此会重新打开并解析 JAR。

## 退出码

- `0`：成功。
- `1`：参数错误、坐标或 javadoc classifier 不存在、类/成员/包不存在、搜索无结果，或 JavaDoc JAR 中没有可用索引。

错误信息输出到 stderr；Maven 解析失败时只输出一句简短原因，不会打印完整 Maven 日志。

## 安装

安装后会提供两个可执行文件：

- `javadoc-mcp`：启动 MCP 服务
- `javadoc-cli`：在 shell 中直接查询 JavaDoc

### 方式一：直接通过 npx 使用 MCP

```bash
npx -y javadoc-mcp
```

### 方式二：全局安装

```bash
npm install -g javadoc-mcp
```

安装完成后，可直接运行：

```bash
javadoc-mcp
```

也可以直接在 shell 中调用 CLI：

```bash
javadoc-cli --help
```

如果不想全局安装，可以通过 `npx` 临时调用 CLI：

```bash
npx -y -p javadoc-mcp javadoc-cli --help
```

当前版本已经覆盖 `npx` 和其他符号链接路径下的 CLI 启动场景。

## 配置 MCP 客户端

### Claude Code

推荐直接通过 `npx` 启动，这样不需要手动管理安装路径：

编辑 `~/.claude/settings.json`：

```json
{
  "mcpServers": {
    "javadoc": {
      "command": "npx",
      "args": ["-y", "javadoc-mcp"]
    }
  }
}
```

如果你已经全局安装，也可以写成：

```json
{
  "mcpServers": {
    "javadoc": {
      "command": "javadoc-mcp",
      "args": []
    }
  }
}
```

### Claude Desktop

编辑 `claude_desktop_config.json`：

```json
{
  "mcpServers": {
    "javadoc": {
      "command": "npx",
      "args": ["-y", "javadoc-mcp"]
    }
  }
}
```

## 从源码开发

```bash
npm install
npm run build
npm test
```

构建产物输出到 `dist/` 目录。

本地开发时也可以直接运行 CLI：

```bash
node dist/cli.js --help
```

### 调试

使用 MCP Inspector 进行交互式测试：

```bash
npx @modelcontextprotocol/inspector node dist/index.js
```

## 使用示例

### CLI

```bash
javadoc-cli list-packages \
  --group-id org.apache.commons \
  --artifact-id commons-lang3 \
  --version 3.14.0

javadoc-cli list-classes \
  --group-id org.apache.commons \
  --artifact-id commons-lang3 \
  --version 3.14.0 \
  --package-name org.apache.commons.lang3

javadoc-cli get-class \
  --group-id org.apache.commons \
  --artifact-id commons-lang3 \
  --version 3.14.0 \
  --class-name org.apache.commons.lang3.StringUtils

javadoc-cli get-member \
  --group-id org.apache.commons \
  --artifact-id commons-lang3 \
  --version 3.14.0 \
  --class-name org.apache.commons.lang3.StringUtils \
  --member-name join

javadoc-cli search \
  --group-id org.apache.commons \
  --artifact-id commons-lang3 \
  --version 3.14.0 \
  --query String \
  --category type \
  --limit 20 \
  --offset 0
```

### MCP

典型的浏览流程：

```
1. list_packages(groupId="org.apache.commons", artifactId="commons-lang3", version="3.14.0")
   → 获取所有包名

2. list_classes(..., packageName="org.apache.commons.lang3")
   → 查看包中的类型列表

3. get_class(..., className="org.apache.commons.lang3.StringUtils")
   → 查看 StringUtils 类的概览和方法摘要

4. get_member(..., className="org.apache.commons.lang3.StringUtils", memberName="join")
   → 查看 join 方法的完整文档

5. search(..., query="String", category="type", limit=20, offset=0)
   → 搜索名称或完整类名含 "String" 的类型，并分页返回

6. search(..., query="org.apache.commons.lang3.StringUtils.join")
   → 在未指定 `category` 时跨类型/成员/包搜索，按完整成员引用查找成员
```

## 本地仓库

JavaDoc JAR 直接使用 Maven 本地仓库中的文件，默认路径为 `~/.m2/repository`。如果 `~/.m2/settings.xml` 中配置了 `<localRepository>`，则使用该路径。

如需重新拉取某个文档，可删除对应坐标下的 `*-javadoc.jar` 后再次调用工具。`javadoc-mcp` 不维护持久化索引缓存；MCP 服务进程内会缓存已打开的 ZIP，但新进程或重启后会重新解析。

## 技术栈

- TypeScript (ES Modules)
- `@modelcontextprotocol/sdk` — MCP 协议实现
- `cheerio` — HTML 解析
- `adm-zip` — 直接从 JAR 读取文件，不解压到磁盘
- `zod` — 参数校验

## 仓库与反馈

- GitHub: https://github.com/loong95/javadoc-mcp
- Issues: https://github.com/loong95/javadoc-mcp/issues
