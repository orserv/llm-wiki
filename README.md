<div align="center">

# LLM-Wiki

**一个能自我构建的个人知识库**

*基于 Karpathy 的 LLM Wiki 方法论 —— LLM 阅读你的文档，构建结构化 Wiki，并持续保持更新*

![Python](https://img.shields.io/badge/Python-3.10+-3776AB?logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-0.136-009688?logo=fastapi&logoColor=white)
![Obsidian](https://img.shields.io/badge/Obsidian-Compatible-7C3AED?logo=obsidian&logoColor=white)
![License](https://img.shields.io/badge/License-MIT-green)

</div>

---

## 项目简介

LLM-Wiki 是一个**自我构建的个人知识库**。与传统 RAG（每次查询都重新检索）不同，LLM 会从你的资料中**增量构建并维护一个持久化的 Wiki**。知识只编译一次并持续更新，而非每次查询都重新推导。

本项目基于 [Andrej Karpathy 的 LLM Wiki 方法论](https://gist.github.com/karpathy/442a6bf555914893e9891c11519de94f)，实现为一个 Python Web 应用。

## 核心特性

- **两步思维链摄入**：AI 先分析资料提取关键信息，再生成结构化 Wiki 页面
- **多阶段查询检索**：关键词搜索 + 标题匹配 + AI 回答，结果自动存为新页面
- **知识图谱**：扫描 `[[wikilinks]]` 构建关联网络，可视化展示
- **Lint 健康检查**：检测孤立页面、断链、空页面
- **Obsidian 兼容**：Wiki 目录可直接作为 Obsidian 仓库打开

## 快速开始

```bash
git clone git@github_orserv:orserv/llm-wiki-new.git
cd llm-wiki-new
pip install -r requirements.txt
cp .env.example .env
# 编辑 .env 填入 API Key
python main.py
```

访问 `http://localhost:8000`。

## 项目结构

```
llm-wiki-new/              ← 项目源码（提交到 Git）
├── main.py                ← 后端服务（FastAPI + OpenAI SDK）
├── static/                ← 前端文件
│   ├── index.html         ← 页面
│   ├── style.css          ← 样式（支持亮色/暗色主题）
│   └── app.js             ← 交互逻辑
├── samples/               ← 示例资料（初始化时自动复制到知识库）
│   └── karpathy-llm-wiki.md
├── requirements.txt       ← Python 依赖
├── .env.example           ← 环境变量模板
├── .gitignore
└── README.md
```

## 知识库结构

运行后会自动生成 `my-wiki/` 目录（用户数据，不提交到 Git）：

```
my-wiki/
├── purpose.md             ← Wiki 的目标和研究范围
├── schema.md              ← 页面类型和命名规则
├── raw/
│   └── sources/           ← 上传的原始资料（不可变）
├── wiki/
│   ├── index.md           ← 内容目录（自动生成，带摘要）
│   ├── log.md             ← 操作日志（格式：## [日期] 操作 | 详情）
│   ├── overview.md        ← 全局概要（AI 自动生成）
│   ├── entities/          ← 实体：人物、组织、产品
│   ├── concepts/          ← 概念：理论、方法、技术
│   ├── sources/           ← 资料摘要
│   ├── queries/           ← 保存的问答
│   ├── synthesis/         ← 综合分析
│   └── comparisons/       ← 对比分析
└── .obsidian/             ← Obsidian 配置（自动生成）
```

## API 接口

| 方法 | 路径 | 说明 |
|------|------|------|
| `POST` | `/api/wiki/ingest` | 摄入原始资料，生成 Wiki 页面 |
| `POST` | `/api/wiki/query` | 查询知识库 |
| `GET` | `/api/wiki/pages` | 获取所有页面列表 |
| `GET` | `/api/wiki/pages/{path}` | 获取页面内容 |
| `POST` | `/api/wiki/pages` | 手动创建页面 |
| `PUT` | `/api/wiki/pages/{path}` | 更新页面 |
| `DELETE` | `/api/wiki/pages/{path}` | 删除页面 |
| `GET` | `/api/wiki/graph` | 知识图谱数据 |
| `POST` | `/api/wiki/lint` | 健康检查 |
| `GET` | `/api/purpose` | 获取 Wiki 目标 |
| `PUT` | `/api/purpose` | 更新 Wiki 目标 |

## 使用流程

1. 启动服务，打开浏览器
2. 点击「摄入资料」，粘贴或上传一篇文章
3. AI 自动分析内容，生成多个带交叉引用的 Wiki 页面
4. 在知识树中浏览页面，点击 `[[链接]]` 跳转关联内容
5. 右下角 AI 按钮提问，基于 Wiki 内容回答
6. 持续摄入新资料，Wiki 不断扩展和更新

## 技术栈

| 技术 | 用途 |
|------|------|
| Python 3.10+ | 后端语言 |
| FastAPI | Web 框架 |
| OpenAI SDK | 对接大语言模型（兼容 DeepSeek 等） |
| marked.js | 前端 Markdown 渲染 |
| 原生 HTML/CSS/JS | 前端实现 |

## License

MIT

---

<div align="center">

**基于 [Karpathy 的 LLM Wiki 方法论](https://gist.github.com/karpathy/442a6bf555914893e9891c11519de94f)**

</div>
