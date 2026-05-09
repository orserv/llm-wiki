"""
LLM-Wiki：基于文件夹的个人知识库
====================================
笔记以 Markdown 文件存储在文件夹中，每个笔记一个文件夹，
内含 note.md（笔记正文）和 resources/（图片等资源）。
前端采用悬浮式 AI 对话框，阅读时随时追问。

技术栈：FastAPI + OpenAI SDK + 原生前端
"""

import os
import re
import json
import shutil
import logging
import uuid
from datetime import datetime
from typing import Any

from pydantic import BaseModel
from openai import OpenAI
from fastapi import FastAPI, UploadFile, File
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse, JSONResponse
from starlette.requests import Request

import dotenv

# ==================== 项目根目录 ====================
BASE_DIR = os.path.dirname(os.path.abspath(__file__))

# ==================== 加载环境变量 ====================
dotenv.load_dotenv(os.path.join(BASE_DIR, ".env"))

# ==================== 创建 AI 客户端 ====================
client = OpenAI(
    api_key=os.getenv('OPENAI_API_KEY_FREE0'),
    base_url=os.getenv('OPENAI_BASE_URL0'),
)

# ==================== 日志配置 ====================
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s - %(levelname)s - %(filename)s:%(lineno)d - %(message)s"
)

# ==================== 创建 FastAPI 应用 ====================
app = FastAPI(title="LLM-Wiki 知识库")

# ==================== 目录配置 ====================
STATIC_DIR = os.path.join(BASE_DIR, "static")
NOTES_DIR = os.path.join(BASE_DIR, "notes")

# 挂载静态文件
app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")

# 确保笔记目录存在
os.makedirs(NOTES_DIR, exist_ok=True)


# ==================== 数据模型 ====================

class ApiResponse(BaseModel):
    """统一响应格式"""
    code: int
    message: str
    data: Any


class NoteCreateRequest(BaseModel):
    """创建笔记请求"""
    title: str
    content: str = ""


class NoteUpdateRequest(BaseModel):
    """更新笔记请求"""
    title: str
    content: str


class AskRequest(BaseModel):
    """追问请求"""
    question: str


# ==================== AI 提示词 ====================

NOTE_SYSTEM_PROMPT = """你是一个专业的个人知识库助手。用户给你一个主题，你需要生成一份结构清晰的 Markdown 笔记。

## 输出要求
1. 使用 Markdown 格式
2. 包含以下板块（根据主题灵活调整）：
   - 核心概念：简洁解释主题
   - 关键要点：列表形式 3-5 个重点
   - 详细说明：展开讲解，适当举例
   - 实际应用/案例
   - 延伸阅读
3. 语言专业但不晦涩，适合个人学习参考
4. 直接输出内容，不要加前缀说明"""

ASK_SYSTEM_PROMPT = """你是一个智能知识库助手。用户正在阅读一篇笔记，现在有疑问需要你解答。

## 回答要求
1. 优先基于笔记内容回答
2. 笔记中没有相关信息时可补充，但注明"补充知识"
3. 回答简洁明了，直击要点
4. 问题与笔记无关时，礼貌引导回主题"""

CATEGORY_PROMPT = """根据以下笔记标题和内容，判断所属类别。只返回一个类别名称。

可选类别：技术、科学、文化、历史、生活、工作、学习、其他"""


# ==================== 工具函数 ====================

def generate_id() -> str:
    """生成唯一 ID：日期时间 + 随机6位"""
    now = datetime.now().strftime("%Y-%m-%d_%H-%M-%S")
    return f"{now}_{uuid.uuid4().hex[:6]}"


def slugify(title: str) -> str:
    """
    将标题转为文件夹名（slug）
    中文保留，空格和特殊字符转为连字符
    例如："RAG 技术详解" → "rag-技术详解"
    """
    slug = title.lower().strip()
    slug = re.sub(r'[^\w一-鿿]+', '-', slug)
    slug = slug.strip('-')
    return slug or "untitled"


def get_note_dir(note_id: str) -> str:
    """获取笔记文件夹路径"""
    return os.path.join(NOTES_DIR, note_id)


def get_note_md_path(note_id: str) -> str:
    """获取笔记 Markdown 文件路径"""
    return os.path.join(get_note_dir(note_id), "note.md")


def get_resources_dir(note_id: str) -> str:
    """获取笔记资源文件夹路径"""
    return os.path.join(get_note_dir(note_id), "resources")


def get_meta_path(note_id: str) -> str:
    """获取笔记元数据文件路径"""
    return os.path.join(get_note_dir(note_id), "meta.json")


def save_note_meta(note_id: str, meta: dict) -> None:
    """保存笔记元数据到 meta.json"""
    path = get_meta_path(note_id)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(meta, f, ensure_ascii=False, indent=2)


def load_note_meta(note_id: str) -> dict:
    """加载笔记元数据"""
    path = get_meta_path(note_id)
    with open(path, "r", encoding="utf-8") as f:
        return json.load(f)


def load_note_content(note_id: str) -> str:
    """加载笔记 Markdown 内容"""
    path = get_note_md_path(note_id)
    with open(path, "r", encoding="utf-8") as f:
        return f.read()


def save_note_content(note_id: str, content: str) -> None:
    """保存笔记 Markdown 内容"""
    path = get_note_md_path(note_id)
    with open(path, "w", encoding="utf-8") as f:
        f.write(content)


def call_ai(system_prompt: str, user_message: str, temperature: float = 0.7) -> str:
    """
    调用 AI 大模型
    - system_prompt: 系统提示词
    - user_message: 用户消息
    - temperature: 温度（0-1），越高越随机
    """
    response = client.chat.completions.create(
        model="gpt-3.5-turbo",
        messages=[
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_message}
        ],
        stream=False,
        temperature=temperature
    )
    return response.choices[0].message.content


# ==================== API 路由 ====================

@app.get("/")
def index():
    """返回前端页面"""
    return FileResponse(os.path.join(STATIC_DIR, "index.html"))


@app.post("/api/notes")
def create_note(request: NoteCreateRequest) -> ApiResponse:
    """
    创建新笔记

    流程：
    1. 生成唯一 ID，创建笔记文件夹和 resources 子文件夹
    2. 如果用户没提供内容，调用 AI 根据标题生成
    3. 调用 AI 自动分类
    4. 将内容写入 note.md，元数据写入 meta.json
    """
    logging.info(f"创建笔记: {request.title}")

    note_id = generate_id()
    note_dir = get_note_dir(note_id)
    resources_dir = get_resources_dir(note_id)

    # 创建笔记文件夹和资源文件夹
    os.makedirs(note_dir, exist_ok=True)
    os.makedirs(resources_dir, exist_ok=True)

    # 内容为空时由 AI 生成
    if not request.content.strip():
        content = call_ai(NOTE_SYSTEM_PROMPT, request.title)
    else:
        content = request.content

    # AI 自动分类
    category = call_ai(CATEGORY_PROMPT, f"标题：{request.title}\n内容：{content[:200]}", temperature=0.3)
    category = category.strip()

    now = datetime.now().strftime("%Y-%m-%d %H:%M:%S")

    # 保存 Markdown 文件
    save_note_content(note_id, content)

    # 保存元数据
    meta = {
        "id": note_id,
        "title": request.title,
        "category": category,
        "qa_history": [],
        "created_at": now,
        "updated_at": now
    }
    save_note_meta(note_id, meta)

    logging.info(f"笔记创建成功: {note_id}")
    return ApiResponse(code=200, message="笔记创建成功", data={**meta, "content": content})


@app.get("/api/notes")
def list_notes() -> ApiResponse:
    """
    获取所有笔记列表

    扫描 notes/ 目录下的所有子文件夹，
    读取每个文件夹的 meta.json，返回列表
    """
    logging.info("获取笔记列表")
    notes = []

    for name in os.listdir(NOTES_DIR):
        note_dir = os.path.join(NOTES_DIR, name)
        meta_path = os.path.join(note_dir, "meta.json")
        if os.path.isdir(note_dir) and os.path.exists(meta_path):
            try:
                meta = load_note_meta(name)
                notes.append(meta)
            except (json.JSONDecodeError, KeyError):
                continue

    notes.sort(key=lambda x: x.get("created_at", ""), reverse=True)
    return ApiResponse(code=200, message="获取成功", data=notes)


@app.get("/api/notes/{note_id}")
def get_note(note_id: str) -> ApiResponse:
    """获取笔记详情（元数据 + Markdown 内容）"""
    try:
        meta = load_note_meta(note_id)
        content = load_note_content(note_id)
        return ApiResponse(code=200, message="获取成功", data={**meta, "content": content})
    except FileNotFoundError:
        return ApiResponse(code=404, message="笔记不存在", data=None)


@app.put("/api/notes/{note_id}")
def update_note(note_id: str, request: NoteUpdateRequest) -> ApiResponse:
    """更新笔记标题和内容"""
    try:
        meta = load_note_meta(note_id)
        meta["title"] = request.title
        meta["updated_at"] = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        save_note_meta(note_id, meta)
        save_note_content(note_id, request.content)
        return ApiResponse(code=200, message="更新成功", data={**meta, "content": request.content})
    except FileNotFoundError:
        return ApiResponse(code=404, message="笔记不存在", data=None)


@app.delete("/api/notes/{note_id}")
def delete_note(note_id: str) -> ApiResponse:
    """删除笔记（整个文件夹）"""
    note_dir = get_note_dir(note_id)
    if os.path.exists(note_dir):
        shutil.rmtree(note_dir)
    return ApiResponse(code=200, message="删除成功", data=None)


@app.post("/api/notes/{note_id}/ask")
def ask_note(note_id: str, request: AskRequest) -> ApiResponse:
    """
    对笔记追问

    将笔记内容作为上下文，连同用户问题一起发给 AI，
    AI 基于笔记内容回答。问答记录保存到 meta.json。
    """
    logging.info(f"追问: {note_id} - {request.question}")

    try:
        meta = load_note_meta(note_id)
        content = load_note_content(note_id)
    except FileNotFoundError:
        return ApiResponse(code=404, message="笔记不存在", data=None)

    context = f"## 笔记标题\n{meta['title']}\n\n## 笔记内容\n{content}\n\n## 用户问题\n{request.question}"
    answer = call_ai(ASK_SYSTEM_PROMPT, context)

    # 保存问答记录
    meta["qa_history"].append({
        "question": request.question,
        "answer": answer,
        "time": datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    })
    meta["updated_at"] = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    save_note_meta(note_id, meta)

    return ApiResponse(code=200, message="回答成功", data=answer)


@app.post("/api/notes/{note_id}/resources")
async def upload_resource(note_id: str, file: UploadFile = File(...)) -> ApiResponse:
    """
    上传笔记资源文件（图片等）

    文件保存到 notes/{note_id}/resources/ 目录
    返回文件的访问路径，可在 Markdown 中引用
    """
    resources_dir = get_resources_dir(note_id)
    os.makedirs(resources_dir, exist_ok=True)

    filename = file.filename
    filepath = os.path.join(resources_dir, filename)

    with open(filepath, "wb") as f:
        content_bytes = await file.read()
        f.write(content_bytes)

    # 返回可访问的 URL 路径
    url = f"/api/notes/{note_id}/resources/{filename}"
    return ApiResponse(code=200, message="上传成功", data={"url": url, "filename": filename})


@app.get("/api/notes/{note_id}/resources/{filename}")
def get_resource(note_id: str, filename: str):
    """访问笔记资源文件"""
    filepath = os.path.join(get_resources_dir(note_id), filename)
    if os.path.exists(filepath):
        return FileResponse(filepath)
    return JSONResponse(content={"code": 404, "message": "文件不存在", "data": None})


@app.get("/api/categories")
def get_categories() -> ApiResponse:
    """获取分类统计"""
    categories = {}
    for name in os.listdir(NOTES_DIR):
        meta_path = os.path.join(NOTES_DIR, name, "meta.json")
        if os.path.exists(meta_path):
            try:
                meta = load_note_meta(name)
                cat = meta.get("category", "其他")
                categories[cat] = categories.get(cat, 0) + 1
            except (json.JSONDecodeError, KeyError):
                continue
    return ApiResponse(code=200, message="获取成功", data=categories)


# ==================== 异常处理 ====================

@app.exception_handler(Exception)
def handle_exception(request: Request, exc: Exception):
    logging.error(f"异常: {request.url} - {exc}")
    return JSONResponse(content={"code": 500, "message": "服务器内部错误", "data": None})


# ==================== 启动 ====================

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000)
