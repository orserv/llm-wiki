/**
 * LLM-Wiki 知识库 - 前端交互
 * ===============================
 * 笔记以文件夹+Markdown存储，前端采用悬浮式AI对话框
 */

// ==================== 全局状态 ====================
const state = {
    currentNote: null,
    notes: [],
    isLoading: false,
    activeCategory: null,
    searchKeyword: ''
};

const API = '/api';

// ==================== DOM 缓存 ====================
const $ = id => document.getElementById(id);
const el = {
    noteList: $('noteList'),
    noteCount: $('noteCount'),
    categoryTags: $('categoryTags'),
    searchInput: $('searchInput'),
    newNoteBtn: $('newNoteBtn'),
    themeBtn: $('themeBtn'),
    themeBtn2: $('themeBtn2'),

    emptyState: $('emptyState'),
    noteView: $('noteView'),
    noteCategory: $('noteCategory'),
    noteDate: $('noteDate'),
    noteContent: $('noteContent'),
    backBtn: $('backBtn'),
    editBtn: $('editBtn'),
    deleteBtn: $('deleteBtn'),

    editView: $('editView'),
    editTitle: $('editTitle'),
    editTitleInput: $('editTitleInput'),
    editContentInput: $('editContentInput'),
    saveBtn: $('saveBtn'),
    cancelEditBtn: $('cancelEditBtn'),

    chatFab: $('chatFab'),
    chatDialog: $('chatDialog'),
    chatHint: $('chatHint'),
    chatBody: $('chatBody'),
    chatInput: $('chatInput'),
    sendBtn: $('sendBtn'),
    closeChatBtn: $('closeChatBtn')
};

// ==================== 初始化 ====================
document.addEventListener('DOMContentLoaded', async () => {
    bindEvents();
    loadTheme();
    await loadNotes();
    await loadCategories();
});

function bindEvents() {
    el.newNoteBtn.addEventListener('click', () => openEditor());
    el.editBtn.addEventListener('click', () => openEditor(state.currentNote));
    el.deleteBtn.addEventListener('click', deleteNote);
    el.backBtn.addEventListener('click', showEmpty);
    el.saveBtn.addEventListener('click', saveNote);
    el.cancelEditBtn.addEventListener('click', cancelEdit);

    el.chatFab.addEventListener('click', toggleChat);
    el.closeChatBtn.addEventListener('click', () => el.chatDialog.style.display = 'none');
    el.sendBtn.addEventListener('click', sendMessage);
    el.chatInput.addEventListener('keypress', e => { if (e.key === 'Enter') sendMessage(); });

    el.searchInput.addEventListener('input', e => {
        state.searchKeyword = e.target.value.toLowerCase();
        renderNoteList();
    });

    el.themeBtn.addEventListener('click', toggleTheme);
    el.themeBtn2.addEventListener('click', toggleTheme);
}

// ==================== 主题 ====================
function loadTheme() {
    const t = localStorage.getItem('llm-wiki-theme') || 'light';
    applyTheme(t);
}
function toggleTheme() {
    applyTheme(state.theme === 'light' ? 'dark' : 'light');
}
function applyTheme(t) {
    state.theme = t;
    document.body.classList.toggle('theme-dark', t === 'dark');
    const icon = t === 'dark' ? '☀️' : '🌙';
    el.themeBtn.textContent = icon;
    el.themeBtn2.textContent = icon;
    localStorage.setItem('llm-wiki-theme', t);
}

// ==================== 笔记列表 ====================
async function loadNotes() {
    try {
        const res = await fetch(`${API}/notes`);
        const result = await res.json();
        if (result.code === 200) {
            state.notes = result.data || [];
            renderNoteList();
        }
    } catch (e) { console.error('加载笔记失败:', e); }
}

function renderNoteList() {
    el.noteList.innerHTML = '';
    let list = state.notes;

    // 分类筛选
    if (state.activeCategory) {
        list = list.filter(n => n.category === state.activeCategory);
    }
    // 搜索筛选
    if (state.searchKeyword) {
        list = list.filter(n => n.title.toLowerCase().includes(state.searchKeyword));
    }

    el.noteCount.textContent = list.length;

    if (!list.length) {
        el.noteList.innerHTML = `<div style="text-align:center;padding:20px;color:var(--text-3);font-size:0.78rem;">${state.searchKeyword ? '没有匹配的笔记' : '暂无笔记'}</div>`;
        return;
    }

    list.forEach(note => {
        const item = document.createElement('div');
        item.className = `note-item ${note.id === state.currentNote ? 'active' : ''}`;
        const date = (note.created_at || '').slice(5, 16);
        item.innerHTML = `
            <div class="note-item-title">${esc(note.title)}</div>
            <div class="note-item-meta">
                <span class="note-item-cat">${esc(note.category || '其他')}</span>
                <span>${date}</span>
            </div>
        `;
        item.addEventListener('click', () => loadNote(note.id));
        el.noteList.appendChild(item);
    });
}

// ==================== 分类 ====================
async function loadCategories() {
    try {
        const res = await fetch(`${API}/categories`);
        const result = await res.json();
        if (result.code === 200) renderCategories(result.data || {});
    } catch (e) { console.error('加载分类失败:', e); }
}

function renderCategories(cats) {
    el.categoryTags.innerHTML = '';

    const allBtn = document.createElement('button');
    allBtn.className = `cat-tag ${!state.activeCategory ? 'active' : ''}`;
    allBtn.textContent = `全部(${state.notes.length})`;
    allBtn.addEventListener('click', () => { state.activeCategory = null; renderNoteList(); renderCategories(cats); });
    el.categoryTags.appendChild(allBtn);

    for (const [cat, count] of Object.entries(cats)) {
        const btn = document.createElement('button');
        btn.className = `cat-tag ${state.activeCategory === cat ? 'active' : ''}`;
        btn.textContent = `${cat}(${count})`;
        btn.addEventListener('click', () => {
            state.activeCategory = state.activeCategory === cat ? null : cat;
            renderNoteList();
            renderCategories(cats);
        });
        el.categoryTags.appendChild(btn);
    }
}

// ==================== 笔记详情 ====================
async function loadNote(id) {
    try {
        const res = await fetch(`${API}/notes/${id}`);
        const result = await res.json();
        if (result.code !== 200) return alert(result.message);

        state.currentNote = id;
        const note = result.data;

        el.noteCategory.textContent = note.category || '其他';
        el.noteDate.textContent = `创建于 ${note.created_at}`;
        el.noteContent.innerHTML = marked.parse(note.content);

        // 更新聊天提示
        el.chatHint.textContent = `当前笔记：${note.title}`;

        showView('view');
        renderNoteList();
    } catch (e) { console.error('加载笔记失败:', e); }
}

// ==================== 编辑 ====================
function openEditor(id = null) {
    if (id) {
        // 编辑模式：加载内容
        fetch(`${API}/notes/${id}`)
            .then(r => r.json())
            .then(result => {
                if (result.code === 200) {
                    el.editTitle.textContent = '编辑笔记';
                    el.editTitleInput.value = result.data.title;
                    el.editContentInput.value = result.data.content;
                    showView('edit');
                }
            });
    } else {
        el.editTitle.textContent = '新建笔记';
        el.editTitleInput.value = '';
        el.editContentInput.value = '';
        showView('edit');
    }
}

function cancelEdit() {
    if (state.currentNote) showView('view');
    else showEmpty();
}

async function saveNote() {
    const title = el.editTitleInput.value.trim();
    const content = el.editContentInput.value.trim();
    if (!title) return alert('请输入标题');

    el.saveBtn.textContent = '保存中...';
    el.saveBtn.disabled = true;

    try {
        const isEdit = !!state.currentNote;
        const url = isEdit ? `${API}/notes/${state.currentNote}` : `${API}/notes`;
        const method = isEdit ? 'PUT' : 'POST';

        const res = await fetch(url, {
            method,
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ title, content })
        });
        const result = await res.json();

        if (result.code === 200) {
            state.currentNote = result.data.id;
            await loadNotes();
            await loadCategories();
            loadNote(result.data.id);
        } else {
            alert(result.message);
        }
    } catch (e) {
        console.error('保存失败:', e);
        alert('保存失败');
    } finally {
        el.saveBtn.textContent = '保存';
        el.saveBtn.disabled = false;
    }
}

async function deleteNote() {
    if (!state.currentNote || !confirm('确定删除这篇笔记？')) return;
    try {
        await fetch(`${API}/notes/${state.currentNote}`, { method: 'DELETE' });
        state.currentNote = null;
        await loadNotes();
        await loadCategories();
        showEmpty();
    } catch (e) { alert('删除失败'); }
}

// ==================== 视图切换 ====================
function showView(v) {
    el.emptyState.style.display = v === 'empty' ? 'flex' : 'none';
    el.noteView.style.display = v === 'view' ? 'flex' : 'none';
    el.editView.style.display = v === 'edit' ? 'flex' : 'none';
}
function showEmpty() {
    state.currentNote = null;
    showView('empty');
    renderNoteList();
}

// ==================== 悬浮对话框 ====================
function toggleChat() {
    const visible = el.chatDialog.style.display !== 'none';
    el.chatDialog.style.display = visible ? 'none' : 'flex';
}

async function sendMessage() {
    const msg = el.chatInput.value.trim();
    if (!msg || state.isLoading) return;

    el.chatInput.value = '';

    // 如果没有选中笔记，直接提示
    if (!state.currentNote) {
        appendChatMsg('assistant', '请先选择一篇笔记，再向我提问哦~');
        return;
    }

    appendChatMsg('user', msg);
    state.isLoading = true;
    showChatLoading();

    try {
        const res = await fetch(`${API}/notes/${state.currentNote}/ask`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ question: msg })
        });
        const result = await res.json();
        hideChatLoading();
        appendChatMsg('assistant', result.code === 200 ? result.data : '回答失败，请重试');
    } catch (e) {
        hideChatLoading();
        appendChatMsg('assistant', '网络错误，请重试');
    } finally {
        state.isLoading = false;
    }
}

function appendChatMsg(role, text) {
    // 移除空提示
    const empty = el.chatBody.querySelector('.chat-empty');
    if (empty) empty.remove();

    const div = document.createElement('div');
    div.className = `chat-msg ${role}`;
    const avatar = role === 'user' ? '🧑' : '🤖';
    div.innerHTML = `
        <div class="chat-msg-avatar">${avatar}</div>
        <div class="chat-msg-bubble">${esc(text)}</div>
    `;
    el.chatBody.appendChild(div);
    el.chatBody.scrollTop = el.chatBody.scrollHeight;
}

function showChatLoading() {
    const div = document.createElement('div');
    div.className = 'chat-msg assistant';
    div.id = 'chatLoading';
    div.innerHTML = `
        <div class="chat-msg-avatar">🤖</div>
        <div class="chat-msg-bubble"><div class="loading"><div class="loading-dot"></div><div class="loading-dot"></div><div class="loading-dot"></div></div></div>
    `;
    el.chatBody.appendChild(div);
    el.chatBody.scrollTop = el.chatBody.scrollHeight;
}

function hideChatLoading() {
    const l = document.getElementById('chatLoading');
    if (l) l.remove();
}

// ==================== 工具 ====================
function esc(t) {
    const d = document.createElement('div');
    d.textContent = t;
    return d.innerHTML;
}
