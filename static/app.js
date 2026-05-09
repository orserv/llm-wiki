/**
 * LLM-Wiki 前端应用
 * ===================
 * 自构建知识库 - 基于 Karpathy 的 LLM Wiki 方法论
 *
 * 核心功能：
 * - 知识树浏览（按类型分组展示页面）
 * - 页面 CRUD（创建、阅读、编辑、删除）
 * - 摄入工作流（粘贴/上传 → AI 生成 Wiki 页面）
 * - 知识问答（带上下文的多轮对话）
 * - 知识图谱（页面关联可视化）
 * - 健康检查（断链、孤立页面检测）
 */

// ==================== 状态管理 ====================

/** 应用全局状态 */
const state = {
  /** 所有 Wiki 页面列表 */
  pages: [],
  /** 当前正在查看的页面路径 */
  currentPage: null,
  /** 原始资料列表 */
  rawSources: [],
  /** 聊天消息历史 */
  chatHistory: [],
  /** 当前激活的视图：empty | page | ingest | graph | purpose | lint */
  activeView: 'empty',
  /** 聊天对话框是否打开 */
  chatOpen: false,
  /** 上传的文件对象（用于摄入） */
  uploadedFile: null,
  /** 上传文件的文本内容 */
  uploadedContent: '',
  /** 图谱数据缓存 */
  graphData: null,
};

// ==================== DOM 元素引用 ====================

/** 快捷获取 DOM 元素 */
const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => document.querySelectorAll(sel);

// ==================== 工具函数 ====================

/**
 * 发送 API 请求
 * @param {string} url - 请求地址
 * @param {object} options - fetch 选项
 * @returns {Promise<object>} API 响应数据
 */
async function api(url, options = {}) {
  try {
    const res = await fetch(url, {
      headers: { 'Content-Type': 'application/json', ...options.headers },
      ...options,
    });
    const data = await res.json();
    if (data.code !== 200) {
      throw new Error(data.message || '请求失败');
    }
    return data;
  } catch (err) {
    console.error(`API 请求失败: ${url}`, err);
    throw err;
  }
}

/**
 * 显示通知条
 * @param {string} message - 通知内容
 * @param {'success'|'error'|'info'} type - 通知类型
 */
function showToast(message, type = 'info') {
  const container = $('#toastContainer');
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  toast.textContent = message;
  container.appendChild(toast);
  // 3 秒后自动移除
  setTimeout(() => toast.remove(), 3000);
}

/**
 * 页面类型映射（英文 → 中文显示名）
 */
const PAGE_TYPE_LABELS = {
  entity: '实体',
  concept: '概念',
  source: '资料',
  query: '研究',
  synthesis: '综合分析',
  comparison: '对比',
  index: '目录',
  overview: '概要',
  log: '日志',
  unknown: '未知',
};

/**
 * 页面类型对应图标
 */
const PAGE_TYPE_ICONS = {
  entity: '&#9679;',     // 实体：圆点
  concept: '&#9670;',    // 概念：菱形
  source: '&#9654;',     // 资料：三角
  query: '&#10067;',     // 研究：问号
  synthesis: '&#10024;', // 综合：星
  comparison: '&#8644;', // 对比：双箭头
  index: '&#9776;',      // 目录：菜单
  overview: '&#9733;',   // 概要：星
  log: '&#9998;',        // 日志：铅笔
  unknown: '&#9679;',
};

/**
 * 格式化文件大小
 * @param {number} bytes - 字节数
 * @returns {string} 格式化后的大小
 */
function formatSize(bytes) {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
}

// ==================== 视图切换 ====================

/**
 * 切换主内容区的视图
 * @param {string} viewName - 视图名称
 */
function switchView(viewName) {
  state.activeView = viewName;
  // 隐藏所有视图
  $$('.view').forEach(v => v.style.display = 'none');
  // 显示目标视图
  const viewMap = {
    empty: '#emptyView',
    page: '#pageView',
    ingest: '#ingestView',
    graph: '#graphView',
    purpose: '#purposeView',
    lint: '#lintView',
  };
  const target = $(viewMap[viewName]);
  if (target) {
    target.style.display = 'block';
  }
  // 滚动到顶部
  $('#mainContent').scrollTop = 0;
}

// ==================== 知识树 ====================

/**
 * 加载所有页面并渲染知识树
 */
async function loadPages() {
  try {
    const res = await api('/api/wiki/pages');
    state.pages = res.data || [];
    renderWikiTree();
  } catch (err) {
    showToast('加载页面列表失败', 'error');
  }
}

/**
 * 渲染知识树：按页面类型分组展示
 * 结构：类型分组（可折叠）→ 页面列表
 */
function renderWikiTree() {
  const tree = $('#wikiTree');
  const pages = state.pages;

  if (pages.length === 0) {
    tree.innerHTML = '<div class="tree-loading">暂无页面，点击"摄入资料"开始</div>';
    return;
  }

  // 按类型分组
  const groups = {};
  pages.forEach(p => {
    const type = p.type || 'unknown';
    if (!groups[type]) groups[type] = [];
    groups[type].push(p);
  });

  // 定义类型显示顺序
  const typeOrder = ['entity', 'concept', 'source', 'query', 'synthesis', 'comparison', 'index', 'overview', 'log', 'unknown'];

  let html = '';
  typeOrder.forEach(type => {
    if (!groups[type] || groups[type].length === 0) return;

    const label = PAGE_TYPE_LABELS[type] || type;
    const icon = PAGE_TYPE_ICONS[type] || '&#9679;';

    html += `<div class="tree-group">`;
    html += `<div class="tree-group-header expanded" data-type="${type}">
      <span class="tree-arrow">&#9654;</span>
      <span>${label}</span>
      <span class="tree-count">${groups[type].length}</span>
    </div>`;
    html += `<div class="tree-group-items">`;

    // 按标题排序
    groups[type].sort((a, b) => a.title.localeCompare(b.title));
    groups[type].forEach(p => {
      const isActive = state.currentPage === p.path ? 'active' : '';
      html += `<div class="tree-item ${isActive}" data-path="${p.path}" title="${p.title}">
        <span class="tree-item-icon">${icon}</span>
        <span>${p.title}</span>
      </div>`;
    });

    html += `</div></div>`;
  });

  tree.innerHTML = html;

  // 绑定事件：展开/折叠分组
  tree.querySelectorAll('.tree-group-header').forEach(header => {
    header.addEventListener('click', () => {
      header.classList.toggle('expanded');
    });
  });

  // 绑定事件：点击页面项
  tree.querySelectorAll('.tree-item').forEach(item => {
    item.addEventListener('click', () => {
      const path = item.dataset.path;
      openPage(path);
    });
  });
}

// ==================== 原始资料 ====================

/**
 * 加载原始资料列表并渲染到侧边栏
 */
async function loadRawSources() {
  try {
    const res = await api('/api/raw/sources');
    state.rawSources = res.data || [];
    renderRawSources();
  } catch (err) {
    console.error('加载原始资料失败', err);
  }
}

/**
 * 渲染原始资料列表
 */
function renderRawSources() {
  const container = $('#rawSources');
  if (state.rawSources.length === 0) {
    container.innerHTML = '<div class="tree-loading">暂无资料</div>';
    return;
  }

  let html = '';
  state.rawSources.forEach(f => {
    html += `<div class="raw-source-item" title="${f.name} (${formatSize(f.size)})">
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><polyline points="14 2 14 8 20 8"/>
      </svg>
      <span class="raw-source-name">${f.name}</span>
    </div>`;
  });
  container.innerHTML = html;
}

// ==================== 页面操作 ====================

/**
 * 打开并阅读一个 Wiki 页面
 * @param {string} path - 页面相对路径
 */
async function openPage(path) {
  try {
    const res = await api(`/api/wiki/pages/${path}`);
    const page = res.data;
    state.currentPage = path;

    // 更新页面头部
    const type = page.meta?.type || 'unknown';
    const label = PAGE_TYPE_LABELS[type] || type;
    $('#pageTypeBadge').textContent = label;
    $('#pageTitle').textContent = page.meta?.title || path;
    $('#pageDate').textContent = page.meta?.created || '';

    // 渲染标签
    const tags = page.meta?.tags || [];
    const tagsContainer = $('#pageTags');
    if (Array.isArray(tags) && tags.length > 0) {
      tagsContainer.innerHTML = tags.map(t => `<span class="tag">${t}</span>`).join('');
    } else {
      tagsContainer.innerHTML = '';
    }

    // 渲染 Markdown 内容
    // 将 [[wikilink]] 语法转换为可点击的链接
    let content = page.content || '';
    content = content.replace(/\[\[(.+?)\]\]/g, (match, title) => {
      return `<span class="wikilink" data-title="${title}">${title}</span>`;
    });

    // 使用 marked.js 渲染 Markdown
    if (typeof marked !== 'undefined') {
      // 配置 marked：允许 HTML，启用 GFM
      marked.setOptions({ breaks: true, gfm: true });
      $('#pageBody').innerHTML = marked.parse(content);
    } else {
      // 如果 marked 未加载，直接显示原文
      $('#pageBody').innerHTML = `<pre>${content}</pre>`;
    }

    // 绑定 wikilink 点击事件
    $('#pageBody').querySelectorAll('.wikilink').forEach(link => {
      link.addEventListener('click', () => {
        const title = link.dataset.title;
        // 根据标题查找对应页面
        const target = state.pages.find(p => p.title === title);
        if (target) {
          openPage(target.path);
        } else {
          showToast(`未找到页面: ${title}`, 'info');
        }
      });
    });

    // 切换到页面视图并高亮侧边栏
    switchView('page');
    updateTreeHighlight(path);

    // 更新聊天上下文提示
    $('#chatContext').textContent = `当前: ${page.meta?.title || path}`;
  } catch (err) {
    showToast(`打开页面失败: ${err.message}`, 'error');
  }
}

/**
 * 更新知识树中的高亮状态
 * @param {string} activePath - 当前激活的页面路径
 */
function updateTreeHighlight(activePath) {
  $$('.tree-item').forEach(item => {
    item.classList.toggle('active', item.dataset.path === activePath);
  });
}

/**
 * 打开编辑模态框
 * @param {'create'|'edit'} mode - 模式：创建或编辑
 */
async function openEditModal(mode) {
  const modal = $('#editModal');
  const titleInput = $('#editTitle');
  const contentInput = $('#editContent');

  if (mode === 'edit' && state.currentPage) {
    // 编辑模式：加载当前页面内容
    $('#editModalTitle').textContent = '编辑页面';
    try {
      const res = await api(`/api/wiki/pages/${state.currentPage}`);
      titleInput.value = res.data.meta?.title || '';
      contentInput.value = res.data.raw || '';
    } catch (err) {
      showToast('加载页面内容失败', 'error');
      return;
    }
  } else {
    // 创建模式
    $('#editModalTitle').textContent = '新建页面';
    titleInput.value = '';
    contentInput.value = '';
  }

  modal.style.display = 'flex';
  titleInput.focus();
}

/**
 * 关闭编辑模态框
 */
function closeEditModal() {
  $('#editModal').style.display = 'none';
}

/**
 * 保存页面（创建或更新）
 */
async function savePage() {
  const title = $('#editTitle').value.trim();
  const content = $('#editContent').value.trim();

  if (!title) {
    showToast('请输入页面标题', 'error');
    return;
  }

  try {
    if (state.currentPage && state.activeView === 'page') {
      // 更新已有页面
      await api(`/api/wiki/pages/${state.currentPage}`, {
        method: 'PUT',
        body: JSON.stringify({ title, content }),
      });
      showToast('页面已更新', 'success');
      closeEditModal();
      // 刷新页面内容
      await openPage(state.currentPage);
    } else {
      // 创建新页面
      const res = await api('/api/wiki/pages', {
        method: 'POST',
        body: JSON.stringify({
          title,
          content,
          page_type: 'concept',
          tags: [],
        }),
      });
      showToast('页面创建成功', 'success');
      closeEditModal();
      // 刷新并打开新页面
      await loadPages();
      if (res.data?.path) {
        await openPage(res.data.path);
      }
    }
  } catch (err) {
    showToast(`保存失败: ${err.message}`, 'error');
  }
}

/**
 * 删除当前页面
 */
async function deletePage() {
  if (!state.currentPage) return;

  const confirmed = confirm('确定要删除此页面吗？此操作不可撤销。');
  if (!confirmed) return;

  try {
    await api(`/api/wiki/pages/${state.currentPage}`, { method: 'DELETE' });
    showToast('页面已删除', 'success');
    state.currentPage = null;
    await loadPages();
    switchView('empty');
  } catch (err) {
    showToast(`删除失败: ${err.message}`, 'error');
  }
}

// ==================== 摄入工作流 ====================

/**
 * 处理文件上传
 * @param {File} file - 上传的文件对象
 */
async function handleFileUpload(file) {
  try {
    const formData = new FormData();
    formData.append('file', file);

    const res = await fetch('/api/upload', { method: 'POST', body: formData });
    const data = await res.json();

    if (data.code === 200) {
      state.uploadedFile = file;
      state.uploadedContent = data.data?.content || '';

      // 显示已上传文件信息
      $('#uploadedFileName').textContent = `${file.name} (${formatSize(file.size)})`;
      $('#uploadedFile').style.display = 'flex';
      $('#uploadZone').style.display = 'none';

      showToast('文件上传成功', 'success');
    } else {
      showToast('文件上传失败', 'error');
    }
  } catch (err) {
    showToast(`上传失败: ${err.message}`, 'error');
  }
}

/**
 * 执行摄入操作
 * 将原始内容发送给 AI，自动生成结构化 Wiki 页面
 */
async function doIngest() {
  const filename = $('#ingestFilename').value.trim();
  const language = $('#ingestLanguage').value;
  let content = '';

  // 获取内容：从粘贴区或上传文件
  const activeTab = $('.tab.active')?.dataset.tab;
  if (activeTab === 'upload' && state.uploadedContent) {
    content = state.uploadedContent;
  } else {
    content = $('#ingestContent').value.trim();
  }

  if (!content) {
    showToast('请输入或上传要摄入的内容', 'error');
    return;
  }

  // 禁用提交按钮，显示加载状态
  const btn = $('#ingestSubmitBtn');
  btn.disabled = true;
  btn.innerHTML = '<span class="spinner"></span> AI 分析中...';

  try {
    const res = await api('/api/wiki/ingest', {
      method: 'POST',
      body: JSON.stringify({ content, filename, language }),
    });

    // 显示摄入结果
    const result = res.data;
    const resultDiv = $('#ingestResult');
    resultDiv.style.display = 'block';

    // 分析结果
    const analysis = result.analysis || '无分析结果';
    $('#resultAnalysis').textContent = analysis;

    // 生成的页面列表
    const pages = result.pages_created || [];
    $('#resultPages').innerHTML = pages.map(title =>
      `<span class="result-page-tag" data-title="${title}">${title}</span>`
    ).join('');

    // 绑定页面标签点击事件
    $$('#resultPages .result-page-tag').forEach(tag => {
      tag.addEventListener('click', () => {
        const title = tag.dataset.title;
        const target = state.pages.find(p => p.title === title);
        if (target) {
          openPage(target.path);
        }
      });
    });

    showToast(res.message || `摄入成功，生成 ${pages.length} 个页面`, 'success');

    // 刷新页面列表和原始资料
    await loadPages();
    await loadRawSources();

    // 清空输入
    $('#ingestContent').value = '';
    $('#ingestFilename').value = '';
  } catch (err) {
    showToast(`摄入失败: ${err.message}`, 'error');
  } finally {
    btn.disabled = false;
    btn.innerHTML = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
      <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>
    </svg> 开始摄入`;
  }
}

// ==================== 聊天窗口调整大小 ====================

/**
 * 初始化聊天窗口拖拽调整大小功能
 * 左上角手柄可拖拽改变窗口宽高
 */
function initChatResize() {
  const handle = $('#chatResizeHandle');
  const dialog = $('#chatDialog');
  if (!handle || !dialog) return;

  let startX, startY, startW, startH;

  function onMouseDown(e) {
    e.preventDefault();
    startX = e.clientX;
    startY = e.clientY;
    startW = dialog.offsetWidth;
    startH = dialog.offsetHeight;
    document.addEventListener('mousemove', onMouseMove);
    document.addEventListener('mouseup', onMouseUp);
  }

  function onMouseMove(e) {
    // 向左拖拽增大宽度，向上拖拽增大高度
    const dx = startX - e.clientX;
    const dy = startY - e.clientY;
    const newW = Math.max(300, startW + dx);
    const newH = Math.max(350, startH + dy);
    dialog.style.width = newW + 'px';
    dialog.style.height = newH + 'px';
  }

  function onMouseUp() {
    document.removeEventListener('mousemove', onMouseMove);
    document.removeEventListener('mouseup', onMouseUp);
  }

  handle.addEventListener('mousedown', onMouseDown);
}

// ==================== 查询与聊天 ====================

/**
 * 发送查询消息
 * @param {string} question - 用户问题
 */
async function sendQuery(question) {
  if (!question.trim()) return;

  const messagesContainer = $('#chatMessages');

  // 添加用户消息
  state.chatHistory.push({ role: 'user', content: question });
  messagesContainer.innerHTML += `<div class="chat-msg user">
    <div class="chat-msg-content">${escapeHtml(question)}</div>
  </div>`;

  // 添加加载动画
  messagesContainer.innerHTML += `<div class="chat-msg ai" id="chatTyping">
    <div class="chat-typing"><span></span><span></span><span></span></div>
  </div>`;
  scrollToChatBottom();

  try {
    // 构建请求：包含当前页面上下文
    let contextQuestion = question;
    if (state.currentPage) {
      const pageInfo = state.pages.find(p => p.path === state.currentPage);
      if (pageInfo) {
        contextQuestion = `[当前正在阅读: "${pageInfo.title}"] ${question}`;
      }
    }

    const res = await api('/api/wiki/query', {
      method: 'POST',
      body: JSON.stringify({
        question: contextQuestion,
        chat_history: state.chatHistory.slice(-10), // 最近 10 条历史
      }),
    });

    // 移除加载动画
    const typing = $('#chatTyping');
    if (typing) typing.remove();

    // 添加 AI 回复
    const answer = res.data?.answer || '抱歉，我无法回答这个问题。';
    const references = res.data?.references || [];

    state.chatHistory.push({ role: 'assistant', content: answer });

    let refsHtml = '';
    if (references.length > 0) {
      refsHtml = `<div class="chat-refs">${references.map(r =>
        `<span class="chat-ref" data-title="${r}">${r}</span>`
      ).join('')}</div>`;
    }

    // 渲染回答（支持简单 Markdown）
    const renderedAnswer = typeof marked !== 'undefined' ? marked.parse(answer) : escapeHtml(answer);
    messagesContainer.innerHTML += `<div class="chat-msg ai">
      <div class="chat-msg-content">${renderedAnswer}${refsHtml}</div>
    </div>`;

    // 绑定引用标签点击事件
    messagesContainer.querySelectorAll('.chat-ref').forEach(ref => {
      ref.addEventListener('click', () => {
        const title = ref.dataset.title;
        const target = state.pages.find(p => p.title === title);
        if (target) {
          openPage(target.path);
        }
      });
    });
  } catch (err) {
    // 移除加载动画
    const typing = $('#chatTyping');
    if (typing) typing.remove();

    messagesContainer.innerHTML += `<div class="chat-msg ai">
      <div class="chat-msg-content">查询失败: ${escapeHtml(err.message)}</div>
    </div>`;
  }

  scrollToChatBottom();
}

/**
 * 转义 HTML 特殊字符
 * @param {string} str - 原始字符串
 * @returns {string} 转义后的字符串
 */
function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

/**
 * 滚动聊天窗口到底部
 */
function scrollToChatBottom() {
  const container = $('#chatMessages');
  container.scrollTop = container.scrollHeight;
}

// ==================== 知识图谱 ====================

/**
 * 加载知识图谱数据并绘制
 */
async function loadGraph() {
  const canvas = $('#graphCanvas');
  canvas.innerHTML = '<div class="graph-loading">加载图谱数据...</div>';

  try {
    const res = await api('/api/wiki/graph');
    state.graphData = res.data;

    const nodes = res.data.nodes || [];
    const edges = res.data.edges || [];

    // 显示统计信息
    $('#graphStats').innerHTML = `
      <div class="graph-stat"><strong>${nodes.length}</strong> 个节点</div>
      <div class="graph-stat"><strong>${edges.length}</strong> 条关联</div>
    `;

    if (nodes.length === 0) {
      canvas.innerHTML = '<div class="graph-loading">暂无数据，请先摄入一些资料</div>';
      return;
    }

    // 使用 Canvas 2D 绘制力导向图
    drawForceGraph(canvas, nodes, edges);
  } catch (err) {
    canvas.innerHTML = `<div class="graph-loading">加载失败: ${err.message}</div>`;
  }
}

/**
 * 使用 Canvas 2D 绘制力导向图
 * 简化版力导向布局：随机初始位置 + 简单斥力模拟
 *
 * @param {HTMLElement} container - 容器元素
 * @param {Array} nodes - 节点数据 [{id, label, type, size}]
 * @param {Array} edges - 边数据 [{source, target, label}]
 */
function drawForceGraph(container, nodes, edges) {
  container.innerHTML = '';
  const canvas = document.createElement('canvas');
  const rect = container.getBoundingClientRect();
  const W = rect.width;
  const H = rect.height;
  canvas.width = W * 2; // 高清屏
  canvas.height = H * 2;
  canvas.style.width = W + 'px';
  canvas.style.height = H + 'px';
  container.appendChild(canvas);

  const ctx = canvas.getContext('2d');
  ctx.scale(2, 2);

  // 节点类型颜色映射
  const typeColors = {
    entity: getComputedStyle(document.documentElement).getPropertyValue('--graph-node-entity').trim() || '#818cf8',
    concept: getComputedStyle(document.documentElement).getPropertyValue('--graph-node-concept').trim() || '#34d399',
    source: getComputedStyle(document.documentElement).getPropertyValue('--graph-node-source').trim() || '#fbbf24',
    query: getComputedStyle(document.documentElement).getPropertyValue('--graph-node-query').trim() || '#f472b6',
    synthesis: getComputedStyle(document.documentElement).getPropertyValue('--graph-node-synthesis').trim() || '#a78bfa',
    comparison: '#f97316',
  };

  // 为每个节点分配初始位置（圆形分布）
  const nodeMap = {};
  nodes.forEach((n, i) => {
    const angle = (2 * Math.PI * i) / nodes.length;
    const radius = Math.min(W, H) * 0.3;
    n.x = W / 2 + radius * Math.cos(angle);
    n.y = H / 2 + radius * Math.sin(angle);
    n.vx = 0;
    n.vy = 0;
    nodeMap[n.id] = n;
  });

  // 简化力导向迭代
  const iterations = 120;
  for (let iter = 0; iter < iterations; iter++) {
    const k = 1 - iter / iterations; // 逐渐衰减

    // 节点间斥力
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        let dx = nodes[j].x - nodes[i].x;
        let dy = nodes[j].y - nodes[i].y;
        let dist = Math.sqrt(dx * dx + dy * dy) || 1;
        let force = (200 * k) / dist;
        let fx = (dx / dist) * force;
        let fy = (dy / dist) * force;
        nodes[i].vx -= fx;
        nodes[i].vy -= fy;
        nodes[j].vx += fx;
        nodes[j].vy += fy;
      }
    }

    // 边的引力
    edges.forEach(e => {
      const src = nodeMap[e.source];
      const tgt = nodeMap[e.target];
      if (!src || !tgt) return;
      let dx = tgt.x - src.x;
      let dy = tgt.y - src.y;
      let dist = Math.sqrt(dx * dx + dy * dy) || 1;
      let force = dist * 0.01 * k;
      let fx = (dx / dist) * force;
      let fy = (dy / dist) * force;
      src.vx += fx;
      src.vy += fy;
      tgt.vx -= fx;
      tgt.vy -= fy;
    });

    // 中心引力（防止节点飘散）
    nodes.forEach(n => {
      n.vx += (W / 2 - n.x) * 0.005 * k;
      n.vy += (H / 2 - n.y) * 0.005 * k;
    });

    // 更新位置
    nodes.forEach(n => {
      n.vx *= 0.85; // 阻尼
      n.vy *= 0.85;
      n.x += n.vx;
      n.y += n.vy;
      // 边界约束
      n.x = Math.max(30, Math.min(W - 30, n.x));
      n.y = Math.max(30, Math.min(H - 30, n.y));
    });
  }

  // 绘制边
  ctx.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue('--graph-edge').trim() || '#475569';
  ctx.lineWidth = 1;
  ctx.globalAlpha = 0.5;
  edges.forEach(e => {
    const src = nodeMap[e.source];
    const tgt = nodeMap[e.target];
    if (!src || !tgt) return;
    ctx.beginPath();
    ctx.moveTo(src.x, src.y);
    ctx.lineTo(tgt.x, tgt.y);
    ctx.stroke();
  });
  ctx.globalAlpha = 1;

  // 绘制节点
  nodes.forEach(n => {
    const color = typeColors[n.type] || typeColors.concept;
    const r = Math.max(6, Math.min(18, 6 + (n.size || 1) * 2));

    // 光晕
    ctx.beginPath();
    ctx.arc(n.x, n.y, r + 4, 0, Math.PI * 2);
    ctx.fillStyle = color + '33'; // 透明光晕
    ctx.fill();

    // 节点圆
    ctx.beginPath();
    ctx.arc(n.x, n.y, r, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.stroke();

    // 标签
    ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--text-primary').trim() || '#f1f5f9';
    ctx.font = '11px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(n.label, n.x, n.y + r + 14);
  });

  // 点击节点跳转到对应页面
  canvas.addEventListener('click', (e) => {
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;

    for (const n of nodes) {
      const r = Math.max(6, Math.min(18, 6 + (n.size || 1) * 2));
      const dx = mx - n.x;
      const dy = my - n.y;
      if (dx * dx + dy * dy <= r * r) {
        openPage(n.id);
        return;
      }
    }
  });

  // 鼠标悬浮时显示手型
  canvas.addEventListener('mousemove', (e) => {
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    let overNode = false;

    for (const n of nodes) {
      const r = Math.max(6, Math.min(18, 6 + (n.size || 1) * 2));
      const dx = mx - n.x;
      const dy = my - n.y;
      if (dx * dx + dy * dy <= r * r) {
        overNode = true;
        break;
      }
    }

    canvas.style.cursor = overNode ? 'pointer' : 'default';
  });
}

// ==================== Purpose 编辑 ====================

/**
 * 加载 purpose.md 内容
 */
async function loadPurpose() {
  try {
    const res = await api('/api/purpose');
    $('#purposeContent').value = res.data || '';
  } catch (err) {
    $('#purposeContent').value = '';
    showToast('加载 purpose.md 失败', 'error');
  }
}

/**
 * 保存 purpose.md
 */
async function savePurpose() {
  try {
    await api('/api/purpose', {
      method: 'PUT',
      body: JSON.stringify({ content: $('#purposeContent').value }),
    });
    showToast('purpose.md 已保存', 'success');
  } catch (err) {
    showToast(`保存失败: ${err.message}`, 'error');
  }
}

// ==================== 健康检查 ====================

/**
 * 执行 Lint 检查
 * 检测断链、孤立页面、空页面等
 */
async function runLint() {
  switchView('lint');
  $('#lintStats').innerHTML = '<div class="graph-loading">检查中...</div>';
  $('#lintIssues').innerHTML = '';

  try {
    const res = await api('/api/wiki/lint', { method: 'POST' });
    const data = res.data;
    const healthy = data.healthy;
    const total = data.total_pages;
    const issues = data.issues || [];

    // 显示统计
    $('#lintStats').innerHTML = `
      <div class="lint-stat"><strong>${total}</strong> 个页面</div>
      <div class="lint-stat ${healthy ? 'healthy' : 'unhealthy'}">
        ${healthy ? '&#10003; 健康' : `&#9888; ${issues.length} 个问题`}
      </div>
    `;

    // 显示问题列表
    if (issues.length > 0) {
      let html = '';
      issues.forEach(issue => {
        const typeLabel = {
          broken_link: '断链',
          orphan: '孤立',
          empty: '空页',
          error: '错误',
        }[issue.type] || issue.type;

        html += `<div class="lint-issue" data-page="${issue.page}">
          <span class="lint-issue-type ${issue.type}">${typeLabel}</span>
          <span class="lint-issue-page">${issue.page}</span>
          <span class="lint-issue-msg">${issue.message}</span>
        </div>`;
      });
      $('#lintIssues').innerHTML = html;

      // 绑定点击事件：跳转到对应页面
      $$('.lint-issue').forEach(item => {
        item.addEventListener('click', () => {
          const title = item.dataset.page;
          const target = state.pages.find(p => p.title === title);
          if (target) {
            openPage(target.path);
          }
        });
      });
    } else {
      $('#lintIssues').innerHTML = '<div class="tree-loading">没有发现问题，知识库状态良好</div>';
    }

    showToast(healthy ? '知识库状态健康' : `发现 ${issues.length} 个问题`, healthy ? 'success' : 'info');
  } catch (err) {
    $('#lintStats').innerHTML = '';
    showToast(`健康检查失败: ${err.message}`, 'error');
  }
}

// ==================== 初始化知识库 ====================

/**
 * 初始化知识库目录结构
 */
async function initWiki() {
  try {
    await api('/api/wiki/init', { method: 'POST' });
    showToast('知识库初始化成功', 'success');
    // 刷新数据
    await Promise.all([loadPages(), loadRawSources()]);
    if (state.pages.length === 0) {
      switchView('empty');
    }
  } catch (err) {
    showToast(`初始化失败: ${err.message}`, 'error');
  }
}

// ==================== 主题切换 ====================

/**
 * 切换亮色/暗色主题
 */
function toggleTheme() {
  const html = document.documentElement;
  const current = html.getAttribute('data-theme');
  const next = current === 'dark' ? 'light' : 'dark';
  html.setAttribute('data-theme', next);
  localStorage.setItem('wiki-theme', next);

  // 切换图标显示
  const sunIcon = $('.sun-icon');
  const moonIcon = $('.moon-icon');
  if (next === 'dark') {
    sunIcon.style.display = 'none';
    moonIcon.style.display = 'block';
  } else {
    sunIcon.style.display = 'block';
    moonIcon.style.display = 'none';
  }
}

/**
 * 从 localStorage 恢复主题设置
 */
function restoreTheme() {
  const saved = localStorage.getItem('wiki-theme');
  if (saved) {
    document.documentElement.setAttribute('data-theme', saved);
    const sunIcon = $('.sun-icon');
    const moonIcon = $('.moonIcon') || $('.moon-icon');
    if (saved === 'dark') {
      sunIcon.style.display = 'none';
      if (moonIcon) moonIcon.style.display = 'block';
    } else {
      sunIcon.style.display = 'block';
      if (moonIcon) moonIcon.style.display = 'none';
    }
  }
}

// ==================== 搜索功能 ====================

/**
 * 根据关键词过滤知识树
 * @param {string} keyword - 搜索关键词
 */
function filterTree(keyword) {
  const items = $$('.tree-item');
  const groups = $$('.tree-group');
  const kw = keyword.toLowerCase();

  if (!kw) {
    // 清空搜索时恢复所有
    items.forEach(item => item.style.display = '');
    groups.forEach(g => g.style.display = '');
    return;
  }

  // 过滤每项
  items.forEach(item => {
    const title = item.textContent.toLowerCase();
    item.style.display = title.includes(kw) ? '' : 'none';
  });

  // 隐藏没有可见子项的分组
  groups.forEach(group => {
    const visibleItems = group.querySelectorAll('.tree-item:not([style*="display: none"])');
    group.style.display = visibleItems.length > 0 ? '' : 'none';
    // 展开有匹配项的分组
    if (visibleItems.length > 0) {
      const header = group.querySelector('.tree-group-header');
      if (header) header.classList.add('expanded');
    }
  });
}

// ==================== 事件绑定 ====================

/**
 * 绑定所有 UI 事件处理器
 * 在 DOM 加载完成后调用
 */
function bindEvents() {
  // --- 侧边栏切换 ---
  $('#sidebarToggle').addEventListener('click', () => {
    $('#sidebar').classList.toggle('open');
  });

  // 点击主内容区时关闭侧边栏（移动端）
  $('#mainContent').addEventListener('click', () => {
    if (window.innerWidth <= 768) {
      $('#sidebar').classList.remove('open');
    }
  });

  // --- 快捷操作 ---
  $('#goIngestBtn').addEventListener('click', () => {
    switchView('ingest');
    if (window.innerWidth <= 768) $('#sidebar').classList.remove('open');
  });

  $('#goGraphBtn').addEventListener('click', () => {
    switchView('graph');
    loadGraph();
    if (window.innerWidth <= 768) $('#sidebar').classList.remove('open');
  });

  $('#goPurposeBtn').addEventListener('click', () => {
    switchView('purpose');
    loadPurpose();
    if (window.innerWidth <= 768) $('#sidebar').classList.remove('open');
  });

  // --- 空状态按钮 ---
  $('#emptyIngestBtn').addEventListener('click', () => switchView('ingest'));
  $('#emptyInitBtn').addEventListener('click', initWiki);

  // --- 顶部按钮 ---
  $('#initBtn').addEventListener('click', initWiki);
  $('#lintBtn').addEventListener('click', runLint);
  $('#themeToggle').addEventListener('click', toggleTheme);

  // --- 搜索 ---
  $('#searchInput').addEventListener('input', (e) => filterTree(e.target.value));

  // --- 页面操作 ---
  $('#editPageBtn').addEventListener('click', () => openEditModal('edit'));
  $('#deletePageBtn').addEventListener('click', deletePage);
  $('#closeEditModal').addEventListener('click', closeEditModal);
  $('#cancelEditBtn').addEventListener('click', closeEditModal);
  $('#saveEditBtn').addEventListener('click', savePage);

  // 模态框外点击关闭
  $('#editModal').addEventListener('click', (e) => {
    if (e.target === e.currentTarget) closeEditModal();
  });

  // --- 摄入相关 ---
  // 标签切换
  $$('.ingest-tabs .tab').forEach(tab => {
    tab.addEventListener('click', () => {
      $$('.ingest-tabs .tab').forEach(t => t.classList.remove('active'));
      tab.classList.add('active');

      const tabName = tab.dataset.tab;
      $$('.tab-content').forEach(tc => tc.classList.remove('active'));
      $(`#${tabName}Tab`).classList.add('active');
    });
  });

  // 文件上传区
  const uploadZone = $('#uploadZone');
  const fileInput = $('#fileInput');

  uploadZone.addEventListener('click', () => fileInput.click());

  uploadZone.addEventListener('dragover', (e) => {
    e.preventDefault();
    uploadZone.classList.add('drag-over');
  });

  uploadZone.addEventListener('dragleave', () => {
    uploadZone.classList.remove('drag-over');
  });

  uploadZone.addEventListener('drop', (e) => {
    e.preventDefault();
    uploadZone.classList.remove('drag-over');
    if (e.dataTransfer.files.length > 0) {
      handleFileUpload(e.dataTransfer.files[0]);
    }
  });

  fileInput.addEventListener('change', () => {
    if (fileInput.files.length > 0) {
      handleFileUpload(fileInput.files[0]);
    }
  });

  // 清除上传文件
  $('#clearFileBtn').addEventListener('click', () => {
    state.uploadedFile = null;
    state.uploadedContent = '';
    $('#uploadedFile').style.display = 'none';
    $('#uploadZone').style.display = '';
    fileInput.value = '';
  });

  // 摄入提交
  $('#ingestSubmitBtn').addEventListener('click', doIngest);

  // --- Purpose ---
  $('#savePurposeBtn').addEventListener('click', savePurpose);

  // --- 聊天 ---
  $('#chatFab').addEventListener('click', () => {
    state.chatOpen = !state.chatOpen;
    $('#chatDialog').style.display = state.chatOpen ? 'flex' : 'none';
    $('#chatFab').classList.toggle('active', state.chatOpen);
    if (state.chatOpen) {
      $('#chatInput').focus();
    }
  });

  $('#closeChatBtn').addEventListener('click', () => {
    state.chatOpen = false;
    $('#chatDialog').style.display = 'none';
    $('#chatFab').classList.remove('active');
  });

  $('#chatSendBtn').addEventListener('click', () => {
    const input = $('#chatInput');
    const question = input.value.trim();
    if (question) {
      sendQuery(question);
      input.value = '';
    }
  });

  $('#chatInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      const question = e.target.value.trim();
      if (question) {
        sendQuery(question);
        e.target.value = '';
      }
    }
  });

  // --- 聊天窗口拖拽调整大小 ---
  initChatResize();
}

// ==================== 应用启动 ====================

/**
 * 应用初始化入口
 * 恢复主题、绑定事件、加载数据
 */
async function init() {
  // 恢复主题
  restoreTheme();

  // 绑定事件
  bindEvents();

  // 加载初始数据
  await Promise.all([loadPages(), loadRawSources()]);

  // 根据页面数量决定初始视图
  if (state.pages.length === 0) {
    switchView('empty');
  } else {
    // 默认显示空状态，用户可以点击浏览
    switchView('empty');
  }
}

// DOM 就绪后启动应用
document.addEventListener('DOMContentLoaded', init);
