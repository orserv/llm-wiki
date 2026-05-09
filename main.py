"""
LLM-Wiki：自我构建的个人知识库
================================
基于 Andrej Karpathy 的 LLM Wiki 方法论：
- 三层架构：raw（原始资料）→ wiki（LLM 生成）→ config（规则配置）
- 三个核心操作：Ingest（摄入）、Query（查询）、Lint（检查）
- Obsidian 兼容：wiki 目录可直接作为 Obsidian 仓库使用

技术栈：FastAPI + OpenAI SDK + 原生前端
"""

import os
import re
import json
import hashlib
import logging
import uuid
from datetime import datetime
from typing import Any, Optional

from pydantic import BaseModel
from openai import OpenAI
from fastapi import FastAPI, UploadFile, File, Form
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse, JSONResponse
from starlette.requests import Request
import dotenv

# ==================== 项目初始化 ====================
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
dotenv.load_dotenv(os.path.join(BASE_DIR, ".env"))

# AI 客户端（延迟初始化，启动时不需要 API Key）
client: Optional[OpenAI] = None


def get_client() -> OpenAI:
    """获取或创建 OpenAI 客户端"""
    global client
    if client is None:
        api_key = os.getenv('OPENAI_API_KEY_FREE0')
        base_url = os.getenv('OPENAI_BASE_URL0')
        if not api_key:
            raise RuntimeError("未配置 OPENAI_API_KEY_FREE0，请在 .env 文件中设置")
        client = OpenAI(api_key=api_key, base_url=base_url)
    return client

# 日志
logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")

# FastAPI 应用
app = FastAPI(title="LLM-Wiki")

# 目录配置
STATIC_DIR = os.path.join(BASE_DIR, "static")
WIKI_ROOT = os.path.join(BASE_DIR, "my-wiki")  # 默认知识库目录

app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")


# ==================== 知识库目录结构 ====================
# 遵循 Karpathy 方法论的三层架构

def get_wiki_structure(root: str) -> dict:
    """返回知识库的标准目录结构"""
    return {
        "root": root,
        "raw_sources": os.path.join(root, "raw", "sources"),     # 原始资料（不可变）
        "raw_assets": os.path.join(root, "raw", "assets"),       # 原始图片资源
        "wiki": os.path.join(root, "wiki"),                      # Wiki 页面目录
        "wiki_entities": os.path.join(root, "wiki", "entities"), # 实体：人物、组织、产品
        "wiki_concepts": os.path.join(root, "wiki", "concepts"), # 概念：理论、方法、技术
        "wiki_sources": os.path.join(root, "wiki", "sources"),   # 资料摘要
        "wiki_queries": os.path.join(root, "wiki", "queries"),   # 保存的问答
        "wiki_synthesis": os.path.join(root, "wiki", "synthesis"),  # 跨资料综合分析
        "wiki_comparisons": os.path.join(root, "wiki", "comparisons"),  # 对比分析
        "obsidian": os.path.join(root, ".obsidian"),             # Obsidian 配置
        "llm_wiki": os.path.join(root, ".llm-wiki"),             # 应用配置
    }


def init_wiki(root: str) -> None:
    """初始化知识库目录结构"""
    dirs = get_wiki_structure(root)
    for d in dirs.values():
        os.makedirs(d, exist_ok=True)

    # 创建 Obsidian 配置
    obsidian_config = os.path.join(dirs["obsidian"], "app.json")
    if not os.path.exists(obsidian_config):
        with open(obsidian_config, "w") as f:
            json.dump({"showLineNumber": True, "strictLineBreaks": False}, f, indent=2)

    # 创建 purpose.md（Wiki 的灵魂：定义为什么存在）
    purpose_path = os.path.join(root, "purpose.md")
    if not os.path.exists(purpose_path):
        with open(purpose_path, "w", encoding="utf-8") as f:
            f.write("---\ntype: purpose\n---\n# Wiki 目标\n\n定义你的知识库目标、关键问题和研究范围。\n\n## 目标\n\n\n## 关键问题\n\n\n## 研究范围\n\n")

    # 创建 schema.md（Wiki 的结构规则）
    schema_path = os.path.join(root, "schema.md")
    if not os.path.exists(schema_path):
        with open(schema_path, "w", encoding="utf-8") as f:
            f.write("---\ntype: schema\n---\n# Wiki Schema\n\n## 页面类型\n\n- **entity**: 人物、组织、产品\n- **concept**: 理论、方法、技术\n- **source**: 资料摘要\n- **query**: 问答记录\n- **synthesis**: 综合分析\n- **comparison**: 对比分析\n\n## 命名规则\n\n- 文件名使用小写英文和连字符\n- 中文标题写在 frontmatter 的 title 字段\n\n## 交叉引用\n\n使用 `[[页面名称]]` 语法创建链接。\n")

    # 创建 index.md（内容目录）
    index_path = os.path.join(dirs["wiki"], "index.md")
    if not os.path.exists(index_path):
        with open(index_path, "w", encoding="utf-8") as f:
            f.write("---\ntype: index\n---\n# 知识库目录\n\n> 自动生成的目录，每次摄入后更新。\n\n## 实体\n\n## 概念\n\n## 资料\n\n## 研究\n\n")

    # 创建 overview.md（全局概要）
    overview_path = os.path.join(dirs["wiki"], "overview.md")
    if not os.path.exists(overview_path):
        with open(overview_path, "w", encoding="utf-8") as f:
            f.write("---\ntype: overview\n---\n# 知识库概要\n\n> 每次摄入后自动更新的全局概要。\n\n")

    # 创建 log.md（操作日志）
    # 格式遵循 Karpathy 方法论：## [日期] 操作 | 详情
    # 可用 grep "^## \[" log.md | tail -5 快速查看最近操作
    log_path = os.path.join(dirs["wiki"], "log.md")
    if not os.path.exists(log_path):
        with open(log_path, "w", encoding="utf-8") as f:
            f.write("---\ntype: log\n---\n# 操作日志\n\n> 追加式记录，格式：## [日期] 操作 | 详情\n\n")

    # 复制示例资料到 raw/sources/
    samples_dir = os.path.join(BASE_DIR, "samples")
    if os.path.isdir(samples_dir):
        for fname in os.listdir(samples_dir):
            src = os.path.join(samples_dir, fname)
            dst = os.path.join(dirs["raw_sources"], fname)
            if os.path.isfile(src) and not os.path.exists(dst):
                with open(src, "r", encoding="utf-8") as f_in:
                    content = f_in.read()
                with open(dst, "w", encoding="utf-8") as f_out:
                    f_out.write(content)


# ==================== 数据模型 ====================

class ApiResponse(BaseModel):
    code: int
    message: str
    data: Any


class IngestRequest(BaseModel):
    """摄入请求：将原始资料转化为 Wiki 页面"""
    content: str              # 原始内容
    filename: str = ""        # 文件名
    language: str = "zh"      # 语言


class QueryRequest(BaseModel):
    """查询请求：基于 Wiki 内容回答问题"""
    question: str
    chat_history: list = []


class PageCreateRequest(BaseModel):
    """手动创建 Wiki 页面"""
    title: str
    content: str
    page_type: str = "concept"  # entity / concept / source / query / synthesis
    tags: list = []


class PageUpdateRequest(BaseModel):
    title: str
    content: str


# ==================== 工具函数 ====================

def slugify(text: str) -> str:
    """将文本转为文件名 slug"""
    slug = text.lower().strip()
    slug = re.sub(r'[^\w一-鿿]+', '-', slug)
    return slug.strip('-') or "untitled"


def generate_id() -> str:
    return f"{datetime.now().strftime('%Y%m%d_%H%M%S')}_{uuid.uuid4().hex[:4]}"


def file_hash(content: str) -> str:
    """计算内容 SHA256 哈希（用于增量缓存）"""
    return hashlib.sha256(content.encode()).hexdigest()[:16]


def parse_frontmatter(content: str) -> tuple:
    """
    解析 YAML frontmatter
    返回 (metadata_dict, body_content)
    """
    if content.startswith("---"):
        parts = content.split("---", 2)
        if len(parts) >= 3:
            meta_str = parts[1].strip()
            body = parts[2].strip()
            meta = {}
            for line in meta_str.split("\n"):
                if ":" in line:
                    key, val = line.split(":", 1)
                    key = key.strip()
                    val = val.strip()
                    # 解析列表 [a, b, c]
                    if val.startswith("[") and val.endswith("]"):
                        val = [v.strip().strip('"\'') for v in val[1:-1].split(",") if v.strip()]
                    meta[key] = val
            return meta, body
    return {}, content


def make_frontmatter(meta: dict, body: str) -> str:
    """生成带 YAML frontmatter 的 Markdown"""
    lines = ["---"]
    for k, v in meta.items():
        if isinstance(v, list):
            lines.append(f'{k}: [{", ".join(v)}]')
        else:
            lines.append(f'{k}: {v}')
    lines.append("---")
    return "\n".join(lines) + "\n\n" + body


def get_all_wiki_pages(wiki_dir: str) -> list:
    """扫描所有 Wiki 页面，返回 [{path, title, type, tags, ...}]"""
    pages = []
    if not os.path.exists(wiki_dir):
        return pages

    for root, dirs, files in os.walk(wiki_dir):
        for f in files:
            if f.endswith(".md"):
                filepath = os.path.join(root, f)
                rel_path = os.path.relpath(filepath, wiki_dir)
                try:
                    with open(filepath, "r", encoding="utf-8") as fh:
                        content = fh.read()
                    meta, body = parse_frontmatter(content)
                    pages.append({
                        "path": rel_path,
                        "title": meta.get("title", f.replace(".md", "")),
                        "type": meta.get("type", "unknown"),
                        "tags": meta.get("tags", []),
                        "sources": meta.get("sources", []),
                        "created": meta.get("created", ""),
                    })
                except Exception:
                    continue
    return pages


def append_log(wiki_dir: str, action: str, detail: str) -> None:
    r"""
    追加操作日志到 log.md
    格式遵循 Karpathy 方法论：## [日期] 操作 | 详情
    可用 grep "^## \[" log.md | tail -5 快速查看最近操作
    """
    log_path = os.path.join(wiki_dir, "log.md")
    now = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    date_short = datetime.now().strftime("%Y-%m-%d")
    with open(log_path, "a", encoding="utf-8") as f:
        f.write(f"\n## [{date_short}] {action} | {detail}\n\n")


def get_page_summary(wiki_dir: str, page_path: str) -> str:
    """提取页面的第一段作为摘要（用于 index.md）"""
    filepath = os.path.join(wiki_dir, page_path)
    try:
        with open(filepath, "r", encoding="utf-8") as f:
            content = f.read()
        _, body = parse_frontmatter(content)
        # 取第一个非空段落作为摘要
        for line in body.split("\n"):
            line = line.strip()
            if line and not line.startswith("#") and not line.startswith(">") and len(line) > 10:
                return line[:80] + ("..." if len(line) > 80 else "")
    except Exception:
        pass
    return ""


def update_index(wiki_dir: str) -> None:
    """
    根据所有页面重新生成 index.md
    遵循 Karpathy 方法论：index.md 是内容目录，每页含链接和一行摘要
    LLM 每次摄入后更新此文件
    """
    pages = get_all_wiki_pages(wiki_dir)

    by_type = {}
    for p in pages:
        t = p["type"]
        if t not in by_type:
            by_type[t] = []
        by_type[t].append(p)

    type_labels = {
        "entity": "实体", "concept": "概念", "source": "资料",
        "query": "研究", "synthesis": "综合分析", "comparison": "对比",
    }

    lines = [
        "---", "type: index", "---", "",
        "# 知识库目录", "",
        f"> 共 {len(pages)} 个页面，最后更新：{datetime.now().strftime('%Y-%m-%d %H:%M')}", "",
    ]

    for t, label in type_labels.items():
        if t in by_type:
            lines.append(f"## {label}\n")
            for p in sorted(by_type[t], key=lambda x: x["title"]):
                # 提取一行摘要
                summary = get_page_summary(wiki_dir, p["path"])
                if summary:
                    lines.append(f"- [[{p['title']}]] — {summary}")
                else:
                    lines.append(f"- [[{p['title']}]]")
            lines.append("")

    index_path = os.path.join(wiki_dir, "index.md")
    meta = {"type": "index", "updated": datetime.now().strftime("%Y-%m-%d %H:%M:%S")}
    with open(index_path, "w", encoding="utf-8") as f:
        f.write(make_frontmatter(meta, "\n".join(lines)))


def update_overview(wiki_dir: str, purpose_path: str) -> None:
    """调用 AI 生成全局概要"""
    pages = get_all_wiki_pages(wiki_dir)
    purpose = ""
    if os.path.exists(purpose_path):
        with open(purpose_path, "r", encoding="utf-8") as f:
            purpose = f.read()

    pages_summary = "\n".join([f"- [{p['type']}] {p['title']}" for p in pages[:50]])

    prompt = f"""基于以下知识库页面列表和目标，生成一份简洁的全局概要（Markdown 格式）。
概述知识库涵盖的主要领域、关键主题和知识结构。

## 知识库目标
{purpose[:500]}

## 页面列表
{pages_summary}

直接输出概要内容，不要加前缀。"""

    try:
        overview = call_ai(prompt, temperature=0.5)
        meta = {"type": "overview", "updated": datetime.now().strftime("%Y-%m-%d %H:%M:%S")}
        overview_path = os.path.join(wiki_dir, "overview.md")
        with open(overview_path, "w", encoding="utf-8") as f:
            f.write(make_frontmatter(meta, overview))
    except Exception as e:
        logging.error(f"生成概要失败: {e}")


def call_ai(user_prompt: str, system_prompt: str = "", temperature: float = 0.7) -> str:
    """调用 AI 大模型"""
    messages = []
    if system_prompt:
        messages.append({"role": "system", "content": system_prompt})
    messages.append({"role": "user", "content": user_prompt})

    response = get_client().chat.completions.create(
        model="gpt-3.5-turbo",
        messages=messages,
        stream=False,
        temperature=temperature
    )
    return response.choices[0].message.content


# ==================== AI 提示词 ====================

INGEST_SYSTEM_PROMPT = """你是一个知识库构建专家。你的任务是阅读原始资料，提取关键信息并生成结构化的 Wiki 页面。

## 输出格式
请输出 JSON 数组，每个元素是一个 Wiki 页面：
```json
[
  {
    "title": "页面标题",
    "type": "entity 或 concept 或 source",
    "tags": ["标签1", "标签2"],
    "content": "Markdown 格式的页面内容",
    "links": ["其他页面标题1", "其他页面标题2"]
  }
]
```

## 页面类型
- **entity**: 人物、组织、产品等具体实体
- **concept**: 理论、方法、技术等抽象概念
- **source**: 原始资料的摘要

## 内容要求
- 使用 Markdown 格式
- 在内容中使用 `[[页面标题]]` 语法引用其他页面
- 内容要准确、结构清晰
- 每个页面 200-500 字

只输出 JSON 数组，不要其他内容。"""

QUERY_SYSTEM_PROMPT = """你是一个智能知识库助手。基于提供的 Wiki 页面内容回答用户问题。

## 回答要求
1. 优先基于 Wiki 内容回答
2. 引用来源时使用页面标题，如：根据 [[页面标题]] ...
3. Wiki 中没有相关信息时可适当补充，注明"补充知识"
4. 回答简洁准确"""

OVERVIEW_SYSTEM_PROMPT = """你是一个知识库分析专家。基于知识库中的页面列表，生成一份全局概要。

## 要求
1. 概述知识库涵盖的主要领域
2. 列出关键主题和核心概念
3. 指出知识之间的关联
4. 使用 Markdown 格式
5. 200-400 字"""


# ==================== API 路由 ====================

@app.get("/")
def index():
    return FileResponse(os.path.join(STATIC_DIR, "index.html"))


@app.post("/api/wiki/init")
def api_init_wiki() -> ApiResponse:
    """初始化知识库"""
    init_wiki(WIKI_ROOT)
    return ApiResponse(code=200, message="知识库初始化成功", data=None)


@app.get("/api/wiki/structure")
def api_get_structure() -> ApiResponse:
    """获取知识库目录结构"""
    dirs = get_wiki_structure(WIKI_ROOT)
    structure = {}

    for key, path in dirs.items():
        if os.path.exists(path):
            items = []
            if os.path.isdir(path):
                for item in sorted(os.listdir(path)):
                    item_path = os.path.join(path, item)
                    items.append({
                        "name": item,
                        "is_dir": os.path.isdir(item_path),
                        "size": os.path.getsize(item_path) if os.path.isfile(item_path) else 0,
                    })
            structure[key] = {"path": path, "items": items}
        else:
            structure[key] = {"path": path, "items": []}

    return ApiResponse(code=200, message="获取成功", data=structure)


@app.get("/api/wiki/pages")
def api_list_pages() -> ApiResponse:
    """获取所有 Wiki 页面列表"""
    wiki_dir = os.path.join(WIKI_ROOT, "wiki")
    pages = get_all_wiki_pages(wiki_dir)
    return ApiResponse(code=200, message="获取成功", data=pages)


@app.get("/api/wiki/pages/{page_path:path}")
def api_get_page(page_path: str) -> ApiResponse:
    """获取 Wiki 页面内容"""
    filepath = os.path.join(WIKI_ROOT, "wiki", page_path)
    if not filepath.endswith(".md"):
        filepath += ".md"

    if not os.path.exists(filepath):
        return ApiResponse(code=404, message="页面不存在", data=None)

    with open(filepath, "r", encoding="utf-8") as f:
        content = f.read()

    meta, body = parse_frontmatter(content)
    return ApiResponse(code=200, message="获取成功", data={
        "path": page_path,
        "meta": meta,
        "content": body,
        "raw": content,
    })


@app.post("/api/wiki/pages")
def api_create_page(request: PageCreateRequest) -> ApiResponse:
    """手动创建 Wiki 页面"""
    wiki_dir = os.path.join(WIKI_ROOT, "wiki")
    type_dir = os.path.join(wiki_dir, request.page_type)
    os.makedirs(type_dir, exist_ok=True)

    slug = slugify(request.title)
    filepath = os.path.join(type_dir, f"{slug}.md")

    meta = {
        "type": request.page_type,
        "title": request.title,
        "tags": request.tags if request.tags else [],
        "sources": [],
        "created": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
    }

    with open(filepath, "w", encoding="utf-8") as f:
        f.write(make_frontmatter(meta, request.content))

    update_index(wiki_dir)
    append_log(wiki_dir, "创建页面", request.title)

    return ApiResponse(code=200, message="页面创建成功", data={"path": f"{request.page_type}/{slug}.md"})


@app.put("/api/wiki/pages/{page_path:path}")
def api_update_page(page_path: str, request: PageUpdateRequest) -> ApiResponse:
    """更新 Wiki 页面"""
    filepath = os.path.join(WIKI_ROOT, "wiki", page_path)
    if not filepath.endswith(".md"):
        filepath += ".md"

    if not os.path.exists(filepath):
        return ApiResponse(code=404, message="页面不存在", data=None)

    with open(filepath, "r", encoding="utf-8") as f:
        old_content = f.read()
    old_meta, _ = parse_frontmatter(old_content)

    old_meta["title"] = request.title
    old_meta["updated"] = datetime.now().strftime("%Y-%m-%d %H:%M:%S")

    with open(filepath, "w", encoding="utf-8") as f:
        f.write(make_frontmatter(old_meta, request.content))

    return ApiResponse(code=200, message="更新成功", data=None)


@app.delete("/api/wiki/pages/{page_path:path}")
def api_delete_page(page_path: str) -> ApiResponse:
    """删除 Wiki 页面"""
    filepath = os.path.join(WIKI_ROOT, "wiki", page_path)
    if not filepath.endswith(".md"):
        filepath += ".md"

    if os.path.exists(filepath):
        os.remove(filepath)
        update_index(os.path.join(WIKI_ROOT, "wiki"))
        append_log(os.path.join(WIKI_ROOT, "wiki"), "删除页面", page_path)

    return ApiResponse(code=200, message="删除成功", data=None)


@app.post("/api/wiki/ingest")
def api_ingest(request: IngestRequest) -> ApiResponse:
    """
    摄入原始资料 → 生成 Wiki 页面

    两步思维链摄入：
    1. 分析：LLM 阅读资料，提取关键实体和概念
    2. 生成：LLM 生成结构化 Wiki 页面
    """
    wiki_dir = os.path.join(WIKI_ROOT, "wiki")
    raw_dir = os.path.join(WIKI_ROOT, "raw", "sources")
    os.makedirs(raw_dir, exist_ok=True)

    # 保存原始资料（不可变）
    if request.filename:
        raw_path = os.path.join(raw_dir, request.filename)
        with open(raw_path, "w", encoding="utf-8") as f:
            f.write(request.content)

    # 增量缓存检查
    content_hash = file_hash(request.content)
    cache_file = os.path.join(WIKI_ROOT, ".llm-wiki", "ingest_cache.json")
    os.makedirs(os.path.dirname(cache_file), exist_ok=True)

    cache = {}
    if os.path.exists(cache_file):
        with open(cache_file, "r") as f:
            cache = json.load(f)

    if request.filename and cache.get(request.filename) == content_hash:
        return ApiResponse(code=200, message="内容未变化，跳过摄入", data={"skipped": True})

    # 两步摄入：先分析，再生成
    existing_pages = get_all_wiki_pages(wiki_dir)
    pages_list = ", ".join([p["title"] for p in existing_pages[:30]])

    # 第一步：分析
    analysis_prompt = f"""分析以下资料，提取关键实体、概念和核心观点。

## 已有知识库页面（避免重复）
{pages_list}

## 资料内容
{request.content[:3000]}

请用简洁的结构化方式列出：
1. 关键实体（人物、组织、产品）
2. 核心概念（理论、方法、技术）
3. 主要观点和结论
4. 与已有知识的关联"""

    analysis = call_ai(analysis_prompt, temperature=0.3)

    # 第二步：生成 Wiki 页面
    generate_prompt = f"""基于以下分析结果，生成 Wiki 页面（JSON 数组格式）。

## 已有页面（避免重复，但可以用 [[wikilink]] 引用）
{pages_list}

## 资料分析
{analysis}

## 原始资料（参考）
{request.content[:2000]}

{INGEST_SYSTEM_PROMPT}"""

    result = call_ai(generate_prompt, temperature=0.5)

    # 解析生成的页面
    pages_created = []
    try:
        # 提取 JSON
        json_match = re.search(r'\[.*\]', result, re.DOTALL)
        if json_match:
            pages_data = json.loads(json_match.group())
        else:
            return ApiResponse(code=500, message="AI 输出格式错误", data={"raw": result})

        for page in pages_data:
            page_type = page.get("type", "concept")
            title = page.get("title", "untitled")
            tags = page.get("tags", [])
            content = page.get("content", "")
            links = page.get("links", [])

            type_dir = os.path.join(wiki_dir, page_type)
            os.makedirs(type_dir, exist_ok=True)

            slug = slugify(title)
            filepath = os.path.join(type_dir, f"{slug}.md")

            # 如果页面已存在，追加来源
            sources = [request.filename] if request.filename else []
            if os.path.exists(filepath):
                with open(filepath, "r", encoding="utf-8") as f:
                    old_meta, old_body = parse_frontmatter(f.read())
                old_sources = old_meta.get("sources", [])
                if isinstance(old_sources, str):
                    old_sources = [old_sources]
                sources = list(set(old_sources + sources))

            meta = {
                "type": page_type,
                "title": title,
                "tags": tags,
                "sources": sources,
                "links": links,
                "created": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
            }

            with open(filepath, "w", encoding="utf-8") as f:
                f.write(make_frontmatter(meta, content))

            pages_created.append(title)

        # 更新索引和概要
        update_index(wiki_dir)
        update_overview(wiki_dir, os.path.join(WIKI_ROOT, "purpose.md"))

        # 更新缓存
        if request.filename:
            cache[request.filename] = content_hash
            with open(cache_file, "w") as f:
                json.dump(cache, f, indent=2)

        # 记录日志
        append_log(wiki_dir, "摄入", f"来源: {request.filename or '手动输入'}, 生成 {len(pages_created)} 个页面")

    except json.JSONDecodeError as e:
        logging.error(f"JSON 解析失败: {e}")
        return ApiResponse(code=500, message="AI 输出解析失败", data={"raw": result})
    except Exception as e:
        logging.error(f"摄入失败: {e}")
        return ApiResponse(code=500, message=f"摄入失败: {str(e)}", data=None)

    return ApiResponse(code=200, message=f"摄入成功，生成 {len(pages_created)} 个页面", data={
        "pages_created": pages_created,
        "analysis": analysis,
    })


@app.post("/api/wiki/query")
def api_query(request: QueryRequest) -> ApiResponse:
    """
    查询知识库

    多阶段检索：
    1. 关键词搜索 Wiki 页面
    2. 按相关度排序
    3. LLM 基于检索结果回答
    """
    wiki_dir = os.path.join(WIKI_ROOT, "wiki")
    pages = get_all_wiki_pages(wiki_dir)

    # 阶段 1：关键词搜索
    question_lower = request.question.lower()
    scored_pages = []

    for p in pages:
        score = 0
        title_lower = p["title"].lower()
        # 标题匹配
        if any(word in title_lower for word in question_lower.split()):
            score += 10
        # 关键词匹配
        for word in question_lower.split():
            if len(word) > 1 and word in title_lower:
                score += 3

        if score > 0:
            scored_pages.append((score, p))

    # 如果没有匹配，取最近的页面
    if not scored_pages:
        scored_pages = [(0, p) for p in pages[:5]]

    # 排序取 Top 5
    scored_pages.sort(key=lambda x: x[0], reverse=True)
    top_pages = scored_pages[:5]

    # 阶段 2：读取页面内容
    context_parts = []
    references = []
    for score, p in top_pages:
        filepath = os.path.join(wiki_dir, p["path"])
        try:
            with open(filepath, "r", encoding="utf-8") as f:
                content = f.read()
            _, body = parse_frontmatter(content)
            context_parts.append(f"### [{p['title']}]({p['path']})\n{body}")
            references.append(p["title"])
        except Exception:
            continue

    context = "\n\n---\n\n".join(context_parts)

    # 阶段 3：LLM 回答
    history_text = ""
    if request.chat_history:
        for msg in request.chat_history[-6:]:
            role = msg.get("role", "user")
            content = msg.get("content", "")
            history_text += f"{role}: {content}\n"

    prompt = f"""基于以下 Wiki 页面内容回答用户问题。

## Wiki 页面
{context}

## 对话历史
{history_text}

## 用户问题
{request.question}

{QUERY_SYSTEM_PROMPT}"""

    answer = call_ai(prompt, temperature=0.5)

    # 保存问答记录
    query_dir = os.path.join(wiki_dir, "queries")
    os.makedirs(query_dir, exist_ok=True)
    slug = slugify(request.question[:30])
    query_path = os.path.join(query_dir, f"{slug}.md")

    query_meta = {
        "type": "query",
        "title": request.question[:50],
        "sources": references,
        "created": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
    }
    with open(query_path, "w", encoding="utf-8") as f:
        f.write(make_frontmatter(query_meta, f"## 问题\n\n{request.question}\n\n## 回答\n\n{answer}"))

    return ApiResponse(code=200, message="查询成功", data={
        "answer": answer,
        "references": references,
    })


@app.get("/api/wiki/graph")
def api_get_graph() -> ApiResponse:
    """
    生成知识图谱数据

    扫描所有页面的 [[wikilinks]]，构建节点和边
    """
    wiki_dir = os.path.join(WIKI_ROOT, "wiki")
    pages = get_all_wiki_pages(wiki_dir)

    # 构建标题→路径映射
    title_map = {}
    for p in pages:
        title_map[p["title"]] = p["path"]
        name = os.path.splitext(os.path.basename(p["path"]))[0]
        title_map[name] = p["path"]

    # 节点
    nodes = []
    for i, p in enumerate(pages):
        filepath = os.path.join(wiki_dir, p["path"])
        try:
            with open(filepath, "r", encoding="utf-8") as f:
                content = f.read()
            link_count = len(re.findall(r'\[\[.+?\]\]', content))
        except Exception:
            link_count = 0

        nodes.append({
            "id": p["path"],
            "label": p["title"],
            "type": p["type"],
            "tags": p["tags"],
            "size": max(1, link_count),
        })

    # 边：解析 [[wikilinks]]
    edges = []
    for p in pages:
        filepath = os.path.join(wiki_dir, p["path"])
        try:
            with open(filepath, "r", encoding="utf-8") as f:
                content = f.read()
            links = re.findall(r'\[\[(.+?)\]\]', content)
            for link in links:
                target_path = title_map.get(link)
                if target_path and target_path != p["path"]:
                    edges.append({
                        "source": p["path"],
                        "target": target_path,
                        "label": link,
                    })
        except Exception:
            continue

    return ApiResponse(code=200, message="获取成功", data={"nodes": nodes, "edges": edges})


@app.post("/api/wiki/lint")
def api_lint() -> ApiResponse:
    """
    Lint 检查：检查 Wiki 健康度

    - 孤立页面（没有被任何页面引用）
    - 断链（引用了不存在的页面）
    - 空页面
    - 缺少 frontmatter
    """
    wiki_dir = os.path.join(WIKI_ROOT, "wiki")
    pages = get_all_wiki_pages(wiki_dir)
    issues = []

    title_set = {p["title"] for p in pages}
    referenced = set()

    for p in pages:
        filepath = os.path.join(wiki_dir, p["path"])
        try:
            with open(filepath, "r", encoding="utf-8") as f:
                content = f.read()
            _, body = parse_frontmatter(content)

            # 检查空页面
            if len(body.strip()) < 20:
                issues.append({"type": "empty", "page": p["title"], "message": "页面内容过少"})

            # 检查断链
            links = re.findall(r'\[\[(.+?)\]\]', content)
            for link in links:
                referenced.add(link)
                if link not in title_set:
                    issues.append({"type": "broken_link", "page": p["title"], "message": f"引用了不存在的页面: {link}"})

        except Exception:
            issues.append({"type": "error", "page": p["title"], "message": "无法读取文件"})

    # 检查孤立页面
    for p in pages:
        if p["title"] not in referenced and p["type"] not in ("index", "overview", "log", "purpose", "schema"):
            issues.append({"type": "orphan", "page": p["title"], "message": "页面未被其他页面引用"})

    return ApiResponse(code=200, message="Lint 完成", data={
        "total_pages": len(pages),
        "issues": issues,
        "healthy": len(issues) == 0,
    })


@app.post("/api/upload")
async def api_upload(file: UploadFile = File(...)) -> ApiResponse:
    """上传原始资料文件"""
    raw_dir = os.path.join(WIKI_ROOT, "raw", "sources")
    os.makedirs(raw_dir, exist_ok=True)

    filepath = os.path.join(raw_dir, file.filename)
    content = await file.read()

    with open(filepath, "wb") as f:
        f.write(content)

    # 如果是文本文件，自动触发摄入
    text_content = ""
    try:
        text_content = content.decode("utf-8")
    except UnicodeDecodeError:
        pass

    return ApiResponse(code=200, message="上传成功", data={
        "filename": file.filename,
        "size": len(content),
        "content": text_content[:5000] if text_content else "",
    })


@app.get("/api/raw/sources")
def api_list_sources() -> ApiResponse:
    """获取原始资料列表"""
    raw_dir = os.path.join(WIKI_ROOT, "raw", "sources")
    if not os.path.exists(raw_dir):
        return ApiResponse(code=200, message="获取成功", data=[])

    files = []
    for f in sorted(os.listdir(raw_dir)):
        filepath = os.path.join(raw_dir, f)
        files.append({
            "name": f,
            "size": os.path.getsize(filepath),
            "modified": datetime.fromtimestamp(os.path.getmtime(filepath)).strftime("%Y-%m-%d %H:%M:%S"),
        })

    return ApiResponse(code=200, message="获取成功", data=files)


@app.get("/api/raw/sources/{filename}")
def api_get_source(filename: str) -> ApiResponse:
    """获取原始资料内容"""
    filepath = os.path.join(WIKI_ROOT, "raw", "sources", filename)
    if not os.path.exists(filepath):
        return ApiResponse(code=404, message="文件不存在", data=None)

    with open(filepath, "r", encoding="utf-8") as f:
        content = f.read()

    return ApiResponse(code=200, message="获取成功", data={"filename": filename, "content": content})


@app.get("/api/purpose")
def api_get_purpose() -> ApiResponse:
    """获取 purpose.md"""
    path = os.path.join(WIKI_ROOT, "purpose.md")
    if not os.path.exists(path):
        return ApiResponse(code=404, message="purpose.md 不存在", data=None)
    with open(path, "r", encoding="utf-8") as f:
        return ApiResponse(code=200, message="获取成功", data=f.read())


@app.put("/api/purpose")
def api_update_purpose(request: dict) -> ApiResponse:
    """更新 purpose.md"""
    path = os.path.join(WIKI_ROOT, "purpose.md")
    with open(path, "w", encoding="utf-8") as f:
        f.write(request.get("content", ""))
    return ApiResponse(code=200, message="更新成功", data=None)


@app.get("/api/log")
def api_get_log() -> ApiResponse:
    """获取操作日志"""
    log_path = os.path.join(WIKI_ROOT, "wiki", "log.md")
    if not os.path.exists(log_path):
        return ApiResponse(code=200, message="获取成功", data="")
    with open(log_path, "r", encoding="utf-8") as f:
        return ApiResponse(code=200, message="获取成功", data=f.read())


# ==================== 异常处理 ====================

@app.exception_handler(Exception)
def handle_exception(request: Request, exc: Exception):
    logging.error(f"异常: {request.url} - {exc}")
    return JSONResponse(content={"code": 500, "message": "服务器内部错误", "data": None})


# ==================== 启动 ====================

if __name__ == "__main__":
    # 启动时自动初始化知识库
    init_wiki(WIKI_ROOT)
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000)
