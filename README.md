<div align="center">

# 📚 LLM-Wiki

**基于文件夹的个人 AI 知识库**

*笔记以 Markdown 文件存储，悬浮式 AI 对话框随时追问*

![Python](https://img.shields.io/badge/Python-3.10+-3776AB?logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-0.136-009688?logo=fastapi&logoColor=white)
![Markdown](https://img.shields.io/badge/Markdown-Notes-083FA1?logo=markdown&logoColor=white)
![License](https://img.shields.io/badge/License-MIT-green)

</div>

---

## 📖 项目简介

LLM-Wiki 是一个以**文件夹为单位**管理笔记的个人知识库。每篇笔记是一个独立文件夹，内含 `note.md`（Markdown 正文）和 `resources/`（图片等资源），可以直接用任何 Markdown 编辑器打开编辑。

阅读笔记时，右下角的**悬浮 AI 对话框**让你随时向 AI 追问，获取更深入的解释。

## ✨ 功能特性

### 📁 文件夹式存储
- 每篇笔记一个文件夹：`notes/{id}/note.md` + `notes/{id}/resources/`
- 纯 Markdown 文件，可用 Typora、VS Code 等任意编辑器打开
- 资源文件夹存放图片等附件，Markdown 中可直接引用

### 🤖 AI 能力
- **AI 生成**：输入标题，自动生成结构化笔记内容
- **智能追问**：悬浮对话框随时提问，AI 基于笔记上下文回答
- **自动分类**：AI 根据内容自动判断分类标签

### 💬 悬浮式 AI 对话
- 右下角悬浮按钮，不影响笔记阅读
- 点击展开对话框，支持多轮追问
- 问答记录自动保存到笔记元数据

### 🎨 界面设计
- 双栏布局：左侧笔记列表 + 右侧阅读区
- 搜索框实时过滤笔记
- 分类标签一键筛选
- 亮色/暗色主题切换

## 🛠️ 技术栈

| 技术 | 用途 |
|------|------|
| **Python 3.10+** | 后端语言 |
| **FastAPI** | Web 框架 |
| **OpenAI SDK** | 对接大语言模型 |
| **marked.js** | 前端 Markdown 渲染 |
| **原生 HTML/CSS/JS** | 前端实现 |

## 📁 项目结构

```
llm-wiki-new/
├── main.py                 # FastAPI 后端
├── requirements.txt
├── .env.example
├── notes/                  # 笔记存储目录
│   ├── 2026-05-09_10-00-00_a1b2c3/
│   │   ├── note.md         # 笔记正文（Markdown）
│   │   ├── meta.json       # 元数据（标题、分类、问答历史）
│   │   └── resources/      # 资源文件（图片等）
│   └── ...
└── static/
    ├── index.html          # 前端页面
    ├── style.css           # 样式（含悬浮对话框）
    └── app.js              # 交互逻辑
```

## 🚀 快速开始

```bash
git clone git@github_orserv:orserv/llm-wiki-new.git
cd llm-wiki-new
pip install -r requirements.txt
cp .env.example .env
# 编辑 .env 填入 API Key
python main.py
```

访问 `http://localhost:8000`。

## 📡 API 接口

| 方法 | 路径 | 说明 |
|------|------|------|
| `POST` | `/api/notes` | 创建笔记（支持 AI 生成） |
| `GET` | `/api/notes` | 获取笔记列表 |
| `GET` | `/api/notes/{id}` | 获取笔记详情 |
| `PUT` | `/api/notes/{id}` | 更新笔记 |
| `DELETE` | `/api/notes/{id}` | 删除笔记 |
| `POST` | `/api/notes/{id}/ask` | 对笔记追问 |
| `POST` | `/api/notes/{id}/resources` | 上传资源文件 |
| `GET` | `/api/notes/{id}/resources/{file}` | 访问资源文件 |
| `GET` | `/api/categories` | 获取分类统计 |

## 📜 License

MIT
