/* ── Config ──────────────────────────────────────────── */
const API_BASE = 'http://localhost:5000/api';

/* ── Auth Check ───────────────────────────────────────── */
const token = localStorage.getItem('token');
const user  = JSON.parse(localStorage.getItem('user') || '{}');

if (!token) {
  window.location.href = 'login.html';
}

/* ── State ───────────────────────────────────────────── */
const state = {
  tasks: [],
  stats: { total: 0, pending: 0, inProgress: 0, completed: 0 },
  filters: { status: 'all', priority: 'all', search: '' },
  editingId: null,
};

/* ── DOM Refs ─────────────────────────────────────────── */
const taskList    = document.getElementById('task-list');
const emptyState  = document.getElementById('empty-state');
const modal       = document.getElementById('modal-overlay');
const modalTitle  = document.getElementById('modal-title');
const taskForm    = document.getElementById('task-form');
const formError   = document.getElementById('form-error');
const toast       = document.getElementById('toast');
const searchInput = document.getElementById('search-input');

/* ── Inject User Info into Sidebar ───────────────────── */
const userPanel = document.createElement('div');
userPanel.className = 'user-panel';
userPanel.innerHTML = `
  <div class="user-info">
    ${user.avatar
      ? `<img src="${user.avatar}" class="user-avatar" />`
      : `<div class="user-initials">${(user.name || 'U')[0].toUpperCase()}</div>`
    }
    <div class="user-details">
      <p class="user-name">${user.name || 'User'}</p>
      <p class="user-email">${user.email || ''}</p>
    </div>
  </div>
  <button class="logout-btn" id="logout-btn">Logout</button>
`;
document.querySelector('.sidebar').appendChild(userPanel);
document.getElementById('logout-btn').addEventListener('click', () => {
  localStorage.removeItem('token');
  localStorage.removeItem('user');
  window.location.href = 'login.html';
});

/* ── API Helpers ──────────────────────────────────────── */
async function apiFetch(path, method = 'GET', body = null) {
  const opts = {
    method,
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`,
    },
  };
  if (body) opts.body = JSON.stringify(body);
  const res  = await fetch(`${API_BASE}${path}`, opts);
  const data = await res.json();
  if (res.status === 401) {
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    window.location.href = 'login.html';
  }
  if (!res.ok) throw new Error(data.error || 'API error');
  return data;
}

/* ── Toast ────────────────────────────────────────────── */
let toastTimer;
function showToast(msg, type = 'success') {
  toast.textContent = msg;
  toast.className = `toast show ${type}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.className = 'toast'; }, 3000);
}

/* ── Load & Render ────────────────────────────────────── */
async function loadTasks() {
  try {
    const params = new URLSearchParams();
    if (state.filters.status !== 'all')   params.set('status', state.filters.status);
    if (state.filters.priority !== 'all') params.set('priority', state.filters.priority);
    if (state.filters.search)             params.set('search', state.filters.search);

    const res = await apiFetch(`/tasks?${params}`);
    state.tasks = res.data;
    state.stats  = res.stats;
    renderTasks();
    renderStats();
  } catch (err) {
    showToast('Failed to load tasks.', 'error');
  }
}

function renderTasks() {
  taskList.innerHTML = '';
  if (state.tasks.length === 0) {
    emptyState.style.display = 'flex';
    return;
  }
  emptyState.style.display = 'none';
  state.tasks.forEach((task, i) => {
    const card = buildCard(task, i);
    taskList.appendChild(card);
  });
}

function buildCard(task, idx) {
  const card = document.createElement('div');
  card.className = `task-card priority-${task.priority}${task.status === 'completed' ? ' completed-card' : ''}`;
  card.style.animationDelay = `${idx * 40}ms`;

  const due = task.dueDate ? formatDue(task.dueDate) : null;

  card.innerHTML = `
    <div class="card-top">
      <p class="task-title">${escHtml(task.title)}</p>
      <div class="card-actions">
        <button class="action-btn edit" title="Edit" data-id="${task._id}">✎</button>
        <button class="action-btn delete" title="Delete" data-id="${task._id}">✕</button>
      </div>
    </div>
    ${task.description ? `<p class="task-desc">${escHtml(task.description)}</p>` : ''}
    <div class="card-meta">
      <select class="status-select" data-id="${task._id}">
        <option value="pending"     ${task.status === 'pending'     ? 'selected' : ''}>Pending</option>
        <option value="in-progress" ${task.status === 'in-progress' ? 'selected' : ''}>In Progress</option>
        <option value="completed"   ${task.status === 'completed'   ? 'selected' : ''}>Completed</option>
      </select>
      <span class="badge badge-priority-${task.priority}">${cap(task.priority)}</span>
      ${due ? `<span class="due-date ${due.overdue ? 'overdue' : ''}">📅 ${due.label}</span>` : ''}
    </div>
    ${task.tags?.length ? `
      <div class="tags-row">
        ${task.tags.map(t => `<span class="tag">#${escHtml(t.trim())}</span>`).join('')}
      </div>` : ''}
  `;

  card.querySelector('.status-select').addEventListener('change', async (e) => {
    await quickStatusUpdate(task._id, e.target.value);
  });
  card.querySelector('.action-btn.edit').addEventListener('click', () => openModal(task));
  card.querySelector('.action-btn.delete').addEventListener('click', () => deleteTask(task._id));

  return card;
}

function renderStats() {
  document.getElementById('stat-total').textContent      = state.stats.total;
  document.getElementById('stat-pending').textContent    = state.stats.pending;
  document.getElementById('stat-inprogress').textContent = state.stats.inProgress;
  document.getElementById('stat-done').textContent       = state.stats.completed;

  const pct = state.stats.total
    ? Math.round((state.stats.completed / state.stats.total) * 100) : 0;
  document.getElementById('progress-bar').style.width   = `${pct}%`;
  document.getElementById('progress-label').textContent = `${pct}% complete`;
}

/* ── CRUD ─────────────────────────────────────────────── */
async function quickStatusUpdate(id, status) {
  try {
    await apiFetch(`/tasks/${id}/status`, 'PATCH', { status });
    showToast('Status updated ✓');
    loadTasks();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function deleteTask(id) {
  if (!confirm('Delete this task?')) return;
  try {
    await apiFetch(`/tasks/${id}`, 'DELETE');
    showToast('Task deleted');
    loadTasks();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function clearCompleted() {
  if (!state.stats.completed) return showToast('No completed tasks to clear', 'error');
  if (!confirm(`Delete all ${state.stats.completed} completed tasks?`)) return;
  try {
    const res = await apiFetch('/tasks', 'DELETE');
    showToast(res.message);
    loadTasks();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

/* ── Modal ────────────────────────────────────────────── */
function openModal(task = null) {
  state.editingId = task ? task._id : null;
  modalTitle.textContent = task ? 'Edit Task' : 'New Task';
  formError.textContent  = '';

  document.getElementById('task-id').value        = task?._id || '';
  document.getElementById('input-title').value    = task?.title || '';
  document.getElementById('input-desc').value     = task?.description || '';
  document.getElementById('input-status').value   = task?.status || 'pending';
  document.getElementById('input-priority').value = task?.priority || 'medium';
  document.getElementById('input-due').value      = task?.dueDate ? task.dueDate.slice(0, 10) : '';
  document.getElementById('input-tags').value     = task?.tags?.join(', ') || '';

  modal.classList.add('open');
  setTimeout(() => document.getElementById('input-title').focus(), 200);
}

function closeModal() {
  modal.classList.remove('open');
  state.editingId = null;
}

async function saveTask() {
  formError.textContent = '';
  const title = document.getElementById('input-title').value.trim();
  if (!title) { formError.textContent = 'Title is required.'; return; }

  const payload = {
    title,
    description: document.getElementById('input-desc').value.trim(),
    status:      document.getElementById('input-status').value,
    priority:    document.getElementById('input-priority').value,
    dueDate:     document.getElementById('input-due').value || null,
    tags: document.getElementById('input-tags').value
      .split(',').map(t => t.trim()).filter(Boolean),
  };

  const saveBtn = document.getElementById('save-task');
  saveBtn.disabled = true; saveBtn.textContent = 'Saving…';

  try {
    if (state.editingId) {
      await apiFetch(`/tasks/${state.editingId}`, 'PUT', payload);
      showToast('Task updated ✓');
    } else {
      await apiFetch('/tasks', 'POST', payload);
      showToast('Task created ✓');
    }
    closeModal();
    loadTasks();
  } catch (err) {
    formError.textContent = err.message;
  } finally {
    saveBtn.disabled = false; saveBtn.textContent = 'Save Task';
  }
}

/* ── Filters ──────────────────────────────────────────── */
document.querySelectorAll('.filters .filter-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.filters .filter-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    state.filters.status = btn.dataset.filter;
    loadTasks();
  });
});

document.querySelectorAll('.priority-filters .filter-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.priority-filters .filter-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    state.filters.priority = btn.dataset.priority;
    loadTasks();
  });
});

/* ── Search ───────────────────────────────────────────── */
let searchTimer;
searchInput.addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    state.filters.search = searchInput.value.trim();
    loadTasks();
  }, 350);
});

/* ── Event Listeners ──────────────────────────────────── */
document.getElementById('open-modal').addEventListener('click', () => openModal());
document.getElementById('close-modal').addEventListener('click', closeModal);
document.getElementById('cancel-modal').addEventListener('click', closeModal);
document.getElementById('save-task').addEventListener('click', saveTask);
document.getElementById('clear-completed').addEventListener('click', clearCompleted);
modal.addEventListener('click', (e) => { if (e.target === modal) closeModal(); });
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeModal();
  if ((e.ctrlKey || e.metaKey) && e.key === 'k') { e.preventDefault(); openModal(); }
});

/* ── Helpers ──────────────────────────────────────────── */
function escHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function cap(str) { return str.charAt(0).toUpperCase() + str.slice(1); }
function formatDue(isoDate) {
  const d = new Date(isoDate);
  const today = new Date(); today.setHours(0,0,0,0);
  const overdue = d < today;
  const label = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  return { label, overdue };
}

/* ── Init ─────────────────────────────────────────────── */
loadTasks();