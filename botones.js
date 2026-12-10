/* ==========================================================================
   TodoList — Lógica de Autenticación y Gestión de Tareas (API + MySQL)
   ========================================================================== */

const STORAGE_KEYS = {
    SESSION: 'todoApp_session'
};

// ---------- Utilidades de sesión y API ----------

function getSession() {
    try {
        return JSON.parse(localStorage.getItem(STORAGE_KEYS.SESSION));
    } catch {
        return null;
    }
}

function setSession(sessionObj) {
    localStorage.setItem(STORAGE_KEYS.SESSION, JSON.stringify(sessionObj));
}

function clearSession() {
    localStorage.removeItem(STORAGE_KEYS.SESSION);
}

async function apiRequest(path, options = {}) {
    if (window.location.protocol === 'file:') {
        throw new Error('Abre la app desde http://localhost:3000 (con el servidor encendido) para conectar con MySQL.');
    }

    const session = getSession();
    const headers = {
        'Content-Type': 'application/json',
        ...(options.headers || {})
    };

    if (session && session.token) {
        headers.Authorization = `Bearer ${session.token}`;
    }

    let response;
    try {
        response = await fetch(path, {
            ...options,
            headers
        });
    } catch {
        throw new Error('No se pudo conectar con el servidor. Verifica que esté encendido (npm start).');
    }

    let data = {};
    try {
        data = await response.json();
    } catch {
        data = {};
    }

    if (!response.ok) {
        const err = new Error(data.error || 'Ocurrió un error al comunicarse con el servidor.');
        err.status = response.status;
        throw err;
    }

    return data;
}

function showAuthFeedback(message, type = 'error') {
    const el = document.getElementById('authFeedback');
    if (!el) return;
    el.textContent = message;
    el.className = `feedback-msg visible ${type}`;
}

function hideAuthFeedback() {
    const el = document.getElementById('authFeedback');
    if (!el) return;
    el.className = 'feedback-msg';
    el.textContent = '';
}

function setupPasswordToggles() {
    const toggleButtons = document.querySelectorAll('.toggle-password');
    toggleButtons.forEach((btn) => {
        btn.addEventListener('click', () => {
            const targetId = btn.getAttribute('data-target');
            const input = document.getElementById(targetId);
            if (!input) return;

            const isHidden = input.type === 'password';
            input.type = isHidden ? 'text' : 'password';
            btn.setAttribute(
                'aria-label',
                isHidden ? 'Ocultar contraseña' : 'Mostrar contraseña'
            );
            btn.innerHTML = isHidden
                ? `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                       <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/>
                       <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/>
                       <line x1="1" y1="1" x2="23" y2="23"/>
                   </svg>`
                : `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                       <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/>
                       <circle cx="12" cy="12" r="3"/>
                   </svg>`;
        });
    });
}

// ---------- Autenticación (Login y Registro) ----------

async function login() {
    const usernameInput = document.getElementById('username');
    const passwordInput = document.getElementById('password');
    if (!usernameInput || !passwordInput) return;

    const rawUsername = usernameInput.value.trim();
    const password = passwordInput.value;

    if (!rawUsername || !password) {
        showAuthFeedback('Por favor completa tu usuario y contraseña.');
        return;
    }

    try {
        const data = await apiRequest('/api/auth/login', {
            method: 'POST',
            body: JSON.stringify({ username: rawUsername, password })
        });

        setSession({ token: data.token, user: data.user });
        showAuthFeedback('Sesión iniciada. Abriendo tus tareas...', 'success');

        setTimeout(() => {
            window.location.href = 'tareas.html';
        }, 350);
    } catch (err) {
        showAuthFeedback(err.message);
    }
}

async function registerUser() {
    const usernameInput = document.getElementById('username');
    const passwordInput = document.getElementById('password');
    if (!usernameInput || !passwordInput) return;

    const rawUsername = usernameInput.value.trim();
    const password = passwordInput.value;

    if (rawUsername.length < 2) {
        showAuthFeedback('El usuario debe tener al menos 2 caracteres.');
        usernameInput.focus();
        return;
    }

    if (password.length < 4) {
        showAuthFeedback('La contraseña debe tener al menos 4 caracteres.');
        passwordInput.focus();
        return;
    }

    try {
        const data = await apiRequest('/api/auth/register', {
            method: 'POST',
            body: JSON.stringify({ username: rawUsername, password })
        });

        setSession({ token: data.token, user: data.user });
        showAuthFeedback('Cuenta creada con éxito. Entrando...', 'success');

        setTimeout(() => {
            window.location.href = 'tareas.html';
        }, 550);
    } catch (err) {
        showAuthFeedback(err.message);
    }
}

// ---------- Aplicación de Tareas (tareas.html) ----------

async function initTasksApp() {
    const session = getSession();
    if (!session || !session.token || !session.user) {
        window.location.href = 'todolist.html';
        return;
    }

    // Elementos del DOM
    const greetingTitle = document.getElementById('greetingTitle');
    const currentDateEl = document.getElementById('currentDate');
    const logoutBtn = document.getElementById('logoutBtn');

    const progressLabel = document.getElementById('progressLabel');
    const progressCount = document.getElementById('progressCount');
    const progressFill = document.getElementById('progressFill');

    const taskForm = document.getElementById('taskForm');
    const taskInput = document.getElementById('taskInput');
    const taskPriority = document.getElementById('taskPriority');
    const taskCategory = document.getElementById('taskCategory');
    const taskDueDate = document.getElementById('taskDueDate');

    const filterTabs = document.querySelectorAll('.filter-tab');
    const countAll = document.getElementById('countAll');
    const countPending = document.getElementById('countPending');
    const countCompleted = document.getElementById('countCompleted');
    const searchInput = document.getElementById('searchInput');
    const sortSelect = document.getElementById('sortSelect');

    const taskListEl = document.getElementById('taskList');
    const emptyStateEl = document.getElementById('emptyState');
    const emptyTitleEl = document.getElementById('emptyTitle');
    const emptySubtitleEl = document.getElementById('emptySubtitle');
    const footerSummaryEl = document.getElementById('footerSummary');
    const clearCompletedBtn = document.getElementById('clearCompletedBtn');

    const toastEl = document.getElementById('toast');
    const toastMsgEl = document.getElementById('toastMsg');
    const toastUndoBtn = document.getElementById('toastUndoBtn');

    // Estado local
    let tasks = [];
    let currentFilter = 'all';
    let searchQuery = '';
    let sortBy = 'recent';
    let editingTaskId = null;
    let undoSnapshot = null;
    let toastTimer = null;

    // Saludo y fecha
    greetingTitle.textContent = `Hola, ${session.user.username}`;
    const todayFormatted = new Intl.DateTimeFormat('es-ES', {
        weekday: 'long',
        day: 'numeric',
        month: 'long'
    }).format(new Date());
    currentDateEl.textContent = todayFormatted;

    function handleApiError(err) {
        if (err.status === 401) {
            clearSession();
            window.location.href = 'todolist.html';
            return;
        }
        showStatusToast(err.message);
    }

    async function loadTasksFromServer() {
        try {
            const data = await apiRequest('/api/tasks');
            tasks = Array.isArray(data.tasks) ? data.tasks : [];
            renderTasks();
        } catch (err) {
            handleApiError(err);
        }
    }

    function getLocalTodayIso() {
        const now = new Date();
        const year = now.getFullYear();
        const month = String(now.getMonth() + 1).padStart(2, '0');
        const day = String(now.getDate()).padStart(2, '0');
        return `${year}-${month}-${day}`;
    }

    function formatDueDate(isoDate) {
        if (!isoDate) return '';
        const today = getLocalTodayIso();
        if (isoDate === today) return 'Hoy';
        const [y, m, d] = isoDate.split('-').map(Number);
        const dateObj = new Date(y, m - 1, d);
        return new Intl.DateTimeFormat('es-ES', {
            day: 'numeric',
            month: 'short'
        }).format(dateObj);
    }

    function isOverdue(isoDate, completed) {
        if (!isoDate || completed) return false;
        return isoDate < getLocalTodayIso();
    }

    function showStatusToast(message) {
        undoSnapshot = null;
        toastMsgEl.textContent = message;
        if (toastUndoBtn) toastUndoBtn.style.display = 'none';
        toastEl.classList.add('visible');

        if (toastTimer) clearTimeout(toastTimer);
        toastTimer = setTimeout(() => {
            hideToast();
        }, 5000);
    }

    function showToast(message, deletedTasks) {
        undoSnapshot = deletedTasks;
        toastMsgEl.textContent = message;
        if (toastUndoBtn) toastUndoBtn.style.display = '';
        toastEl.classList.add('visible');

        if (toastTimer) clearTimeout(toastTimer);
        toastTimer = setTimeout(() => {
            hideToast();
        }, 5000);
    }

    function hideToast() {
        toastEl.classList.remove('visible');
        undoSnapshot = null;
        if (toastTimer) {
            clearTimeout(toastTimer);
            toastTimer = null;
        }
    }

    function getFilteredAndSortedTasks() {
        const query = searchQuery.trim().toLowerCase();

        const filtered = tasks.filter((task) => {
            if (currentFilter === 'pending' && task.completed) return false;
            if (currentFilter === 'completed' && !task.completed) return false;

            if (query) {
                const matchesTitle = task.title.toLowerCase().includes(query);
                const matchesCategory = (task.category || '').toLowerCase().includes(query);
                if (!matchesTitle && !matchesCategory) return false;
            }
            return true;
        });

        const priorityWeight = { alta: 3, media: 2, baja: 1 };

        return filtered.sort((a, b) => {
            if (sortBy === 'priority') {
                const diff = (priorityWeight[b.priority] || 0) - (priorityWeight[a.priority] || 0);
                if (diff !== 0) return diff;
                return b.createdAt - a.createdAt;
            }
            if (sortBy === 'dueDate') {
                if (a.dueDate && b.dueDate) {
                    const cmp = a.dueDate.localeCompare(b.dueDate);
                    if (cmp !== 0) return cmp;
                } else if (a.dueDate) {
                    return -1;
                } else if (b.dueDate) {
                    return 1;
                }
                return b.createdAt - a.createdAt;
            }
            return b.createdAt - a.createdAt;
        });
    }

    function updateSummaryUI() {
        const total = tasks.length;
        const completed = tasks.filter((t) => t.completed).length;
        const pending = total - completed;
        const percent = total === 0 ? 0 : Math.round((completed / total) * 100);

        countAll.textContent = total;
        countPending.textContent = pending;
        countCompleted.textContent = completed;

        progressCount.textContent = `${completed} de ${total} completadas`;
        progressFill.style.width = `${percent}%`;

        if (total === 0) {
            progressLabel.textContent = 'Listo para empezar';
        } else if (completed === total) {
            progressLabel.textContent = 'Todo completado por hoy';
        } else {
            progressLabel.textContent = `Tu progreso (${percent}%)`;
        }

        footerSummaryEl.textContent =
            pending === 1 ? '1 tarea pendiente' : `${pending} tareas pendientes`;

        clearCompletedBtn.style.display = completed > 0 ? 'inline-flex' : 'none';
    }

    function createBadge(text, className) {
        const span = document.createElement('span');
        span.className = `badge ${className}`;
        span.textContent = text;
        return span;
    }

    function renderTasks() {
        updateSummaryUI();
        const visibleTasks = getFilteredAndSortedTasks();
        taskListEl.innerHTML = '';

        if (visibleTasks.length === 0) {
            emptyStateEl.classList.add('visible');
            if (searchQuery.trim()) {
                emptyTitleEl.textContent = 'Sin coincidencias';
                emptySubtitleEl.textContent = 'No hay tareas que coincidan con tu búsqueda.';
            } else if (currentFilter === 'completed') {
                emptyTitleEl.textContent = 'Sin tareas completadas';
                emptySubtitleEl.textContent = 'Cuando marques una tarea como lista aparecerá aquí.';
            } else if (currentFilter === 'pending' && tasks.length > 0) {
                emptyTitleEl.textContent = 'Sin pendientes';
                emptySubtitleEl.textContent = 'Has completado todas tus tareas actuales.';
            } else {
                emptyTitleEl.textContent = 'Todo en calma';
                emptySubtitleEl.textContent = 'Aún no tienes tareas aquí. Agrega una cuando estés listo.';
            }
            return;
        }

        emptyStateEl.classList.remove('visible');

        const priorityLabels = {
            alta: 'Alta',
            media: 'Media',
            baja: 'Baja'
        };

        visibleTasks.forEach((task) => {
            const li = document.createElement('li');
            li.className = `task-item${task.completed ? ' completed' : ''}`;
            li.dataset.id = task.id;

            if (editingTaskId === task.id) {
                const editForm = document.createElement('form');
                editForm.className = 'task-edit-form';

                const titleInput = document.createElement('input');
                titleInput.type = 'text';
                titleInput.className = 'task-edit-input';
                titleInput.value = task.title;
                titleInput.maxLength = 160;
                titleInput.required = true;

                const editRow = document.createElement('div');
                editRow.className = 'task-edit-row';

                // Selector prioridad edición
                const prioWrap = document.createElement('div');
                prioWrap.className = 'meta-field';
                const prioSelect = document.createElement('select');
                prioSelect.className = 'meta-select';
                ['baja', 'media', 'alta'].forEach((val) => {
                    const opt = document.createElement('option');
                    opt.value = val;
                    opt.textContent = priorityLabels[val];
                    if (task.priority === val) opt.selected = true;
                    prioSelect.appendChild(opt);
                });
                prioWrap.appendChild(prioSelect);

                // Selector categoría edición
                const catWrap = document.createElement('div');
                catWrap.className = 'meta-field';
                const catSelect = document.createElement('select');
                catSelect.className = 'meta-select';
                ['Personal', 'Trabajo', 'Estudio', 'Hogar', 'Otro'].forEach((val) => {
                    const opt = document.createElement('option');
                    opt.value = val;
                    opt.textContent = val;
                    if (task.category === val) opt.selected = true;
                    catSelect.appendChild(opt);
                });
                catWrap.appendChild(catSelect);

                // Fecha edición
                const dateWrap = document.createElement('div');
                dateWrap.className = 'meta-field';
                const dateInput = document.createElement('input');
                dateInput.type = 'date';
                dateInput.className = 'meta-date';
                dateInput.value = task.dueDate || '';
                dateWrap.appendChild(dateInput);

                // Botones guardar/cancelar
                const actionsWrap = document.createElement('div');
                actionsWrap.className = 'task-edit-actions';

                const cancelBtn = document.createElement('button');
                cancelBtn.type = 'button';
                cancelBtn.className = 'btn btn-ghost btn-sm';
                cancelBtn.textContent = 'Cancelar';
                cancelBtn.addEventListener('click', () => {
                    editingTaskId = null;
                    renderTasks();
                });

                const saveBtn = document.createElement('button');
                saveBtn.type = 'submit';
                saveBtn.className = 'btn btn-save btn-sm';
                saveBtn.textContent = 'Guardar';

                actionsWrap.appendChild(cancelBtn);
                actionsWrap.appendChild(saveBtn);

                editRow.appendChild(prioWrap);
                editRow.appendChild(catWrap);
                editRow.appendChild(dateWrap);
                editRow.appendChild(actionsWrap);

                editForm.appendChild(titleInput);
                editForm.appendChild(editRow);

                editForm.addEventListener('submit', async (e) => {
                    e.preventDefault();
                    const updatedTitle = titleInput.value.trim();
                    if (!updatedTitle) {
                        titleInput.focus();
                        return;
                    }

                    try {
                        const data = await apiRequest(`/api/tasks/${task.id}`, {
                            method: 'PUT',
                            body: JSON.stringify({
                                title: updatedTitle,
                                completed: task.completed,
                                priority: prioSelect.value,
                                category: catSelect.value,
                                dueDate: dateInput.value
                            })
                        });

                        const idx = tasks.findIndex((t) => t.id === task.id);
                        if (idx !== -1) tasks[idx] = data.task;
                        editingTaskId = null;
                        renderTasks();
                    } catch (err) {
                        handleApiError(err);
                    }
                });

                editForm.addEventListener('keydown', (e) => {
                    if (e.key === 'Escape') {
                        editingTaskId = null;
                        renderTasks();
                    }
                });

                li.appendChild(editForm);
                taskListEl.appendChild(li);
                setTimeout(() => titleInput.focus(), 0);
                return;
            }

            // Botón check (completar/descompletar)
            const checkBtn = document.createElement('button');
            checkBtn.type = 'button';
            checkBtn.className = 'task-check';
            checkBtn.setAttribute(
                'aria-label',
                task.completed ? 'Marcar como pendiente' : 'Marcar como completada'
            );
            checkBtn.innerHTML = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>`;
            checkBtn.addEventListener('click', async () => {
                try {
                    const data = await apiRequest(`/api/tasks/${task.id}`, {
                        method: 'PUT',
                        body: JSON.stringify({
                            title: task.title,
                            completed: !task.completed,
                            priority: task.priority,
                            category: task.category,
                            dueDate: task.dueDate
                        })
                    });
                    const idx = tasks.findIndex((t) => t.id === task.id);
                    if (idx !== -1) tasks[idx] = data.task;
                    renderTasks();
                } catch (err) {
                    handleApiError(err);
                }
            });

            // Contenido
            const contentDiv = document.createElement('div');
            contentDiv.className = 'task-content';

            const titleDiv = document.createElement('div');
            titleDiv.className = 'task-title';
            titleDiv.textContent = task.title;
            contentDiv.appendChild(titleDiv);

            const badgesDiv = document.createElement('div');
            badgesDiv.className = 'task-badges';

            const prioLabel = priorityLabels[task.priority] || 'Media';
            badgesDiv.appendChild(
                createBadge(`Prioridad ${prioLabel}`, `badge-priority-${task.priority || 'media'}`)
            );

            if (task.category) {
                badgesDiv.appendChild(createBadge(task.category, 'badge-category'));
            }

            if (task.dueDate) {
                const overdue = isOverdue(task.dueDate, task.completed);
                const formatted = formatDueDate(task.dueDate);
                badgesDiv.appendChild(
                    createBadge(
                        overdue ? `Vencida · ${formatted}` : formatted,
                        overdue ? 'badge-date overdue' : 'badge-date'
                    )
                );
            }

            contentDiv.appendChild(badgesDiv);

            // Botones de acción (editar y eliminar)
            const actionsDiv = document.createElement('div');
            actionsDiv.className = 'task-actions';

            const editBtn = document.createElement('button');
            editBtn.type = 'button';
            editBtn.className = 'icon-btn edit';
            editBtn.title = 'Editar tarea';
            editBtn.setAttribute('aria-label', 'Editar tarea');
            editBtn.innerHTML = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>`;
            editBtn.addEventListener('click', () => {
                editingTaskId = task.id;
                renderTasks();
            });

            const deleteBtn = document.createElement('button');
            deleteBtn.type = 'button';
            deleteBtn.className = 'icon-btn delete';
            deleteBtn.title = 'Eliminar tarea';
            deleteBtn.setAttribute('aria-label', 'Eliminar tarea');
            deleteBtn.innerHTML = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>`;
            deleteBtn.addEventListener('click', async () => {
                const deletedTask = { ...task };
                try {
                    await apiRequest(`/api/tasks/${task.id}`, { method: 'DELETE' });
                    tasks = tasks.filter((t) => t.id !== task.id);
                    if (editingTaskId === task.id) editingTaskId = null;
                    renderTasks();
                    showToast('Tarea eliminada', [deletedTask]);
                } catch (err) {
                    handleApiError(err);
                }
            });

            actionsDiv.appendChild(editBtn);
            actionsDiv.appendChild(deleteBtn);

            li.appendChild(checkBtn);
            li.appendChild(contentDiv);
            li.appendChild(actionsDiv);
            taskListEl.appendChild(li);
        });
    }

    // Eventos principales
    taskForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const title = taskInput.value.trim();
        if (!title) {
            taskInput.focus();
            return;
        }

        try {
            const data = await apiRequest('/api/tasks', {
                method: 'POST',
                body: JSON.stringify({
                    title,
                    completed: false,
                    priority: taskPriority.value,
                    category: taskCategory.value,
                    dueDate: taskDueDate.value
                })
            });

            tasks.unshift(data.task);
            taskInput.value = '';
            taskDueDate.value = '';
            taskInput.focus();

            if (currentFilter === 'completed') {
                currentFilter = 'all';
                filterTabs.forEach((tab) => {
                    const isAll = tab.dataset.filter === 'all';
                    tab.classList.toggle('active', isAll);
                    tab.setAttribute('aria-selected', String(isAll));
                });
            }

            renderTasks();
        } catch (err) {
            handleApiError(err);
        }
    });

    filterTabs.forEach((tab) => {
        tab.addEventListener('click', () => {
            currentFilter = tab.dataset.filter;
            filterTabs.forEach((t) => {
                const active = t === tab;
                t.classList.toggle('active', active);
                t.setAttribute('aria-selected', String(active));
            });
            renderTasks();
        });
    });

    searchInput.addEventListener('input', (e) => {
        searchQuery = e.target.value;
        renderTasks();
    });

    sortSelect.addEventListener('change', (e) => {
        sortBy = e.target.value;
        renderTasks();
    });

    clearCompletedBtn.addEventListener('click', async () => {
        const completedTasks = tasks.filter((t) => t.completed).map((t) => ({ ...t }));
        if (completedTasks.length === 0) return;

        try {
            await apiRequest('/api/tasks/completed', { method: 'DELETE' });
            tasks = tasks.filter((t) => !t.completed);
            renderTasks();
            showToast(
                completedTasks.length === 1
                    ? '1 tarea completada eliminada'
                    : `${completedTasks.length} tareas completadas eliminadas`,
                completedTasks
            );
        } catch (err) {
            handleApiError(err);
        }
    });

    toastUndoBtn.addEventListener('click', async () => {
        if (!undoSnapshot || undoSnapshot.length === 0) return;
        const toRestore = undoSnapshot;
        hideToast();

        try {
            await apiRequest('/api/tasks/restore', {
                method: 'POST',
                body: JSON.stringify({ tasks: toRestore })
            });
            await loadTasksFromServer();
        } catch (err) {
            handleApiError(err);
        }
    });

    logoutBtn.addEventListener('click', () => {
        clearSession();
        window.location.href = 'todolist.html';
    });

    // Atajos definidos en manifest.json (?filter=pending|completed|all, ?action=new)
    const urlParams = new URLSearchParams(window.location.search);
    const paramFilter = urlParams.get('filter');
    if (paramFilter && ['all', 'pending', 'completed'].includes(paramFilter)) {
        currentFilter = paramFilter;
        filterTabs.forEach((tab) => {
            const active = tab.dataset.filter === paramFilter;
            tab.classList.toggle('active', active);
            tab.setAttribute('aria-selected', String(active));
        });
    }

    if (urlParams.get('action') === 'new') {
        setTimeout(() => taskInput.focus(), 50);
    }

    await loadTasksFromServer();
}

// ---------- PWA: Manifest, Service Worker e Instalación ----------

let deferredInstallPrompt = null;
let manifestDataCache = null;

function isRunningAsInstalledApp() {
    return (
        window.matchMedia('(display-mode: standalone)').matches ||
        window.matchMedia('(display-mode: window-controls-overlay)').matches ||
        window.navigator.standalone === true
    );
}

async function loadManifestConfig() {
    if (window.location.protocol === 'file:') return null;
    const manifestLink = document.querySelector('link[rel="manifest"]');
    if (!manifestLink) return null;

    try {
        const res = await fetch(manifestLink.getAttribute('href') || './manifest.json');
        if (!res.ok) return null;
        manifestDataCache = await res.json();

        if (manifestDataCache.theme_color) {
            const themeMeta = document.querySelector('meta[name="theme-color"]');
            if (themeMeta) {
                themeMeta.setAttribute('content', manifestDataCache.theme_color);
            }
        }
        return manifestDataCache;
    } catch {
        return null;
    }
}

function showInstallMessage(message) {
    const authFeedback = document.getElementById('authFeedback');
    if (authFeedback) {
        showAuthFeedback(message, 'success');
        return;
    }

    const toastEl = document.getElementById('toast');
    const toastMsgEl = document.getElementById('toastMsg');
    const toastUndoBtn = document.getElementById('toastUndoBtn');
    if (toastEl && toastMsgEl) {
        toastMsgEl.textContent = message;
        if (toastUndoBtn) toastUndoBtn.style.display = 'none';
        toastEl.classList.add('visible');
        setTimeout(() => {
            toastEl.classList.remove('visible');
            if (toastUndoBtn) toastUndoBtn.style.display = '';
        }, 5500);
    }
}

function setupPWA() {
    loadManifestConfig();

    if ('serviceWorker' in navigator && window.location.protocol !== 'file:') {
        navigator.serviceWorker.register('./sw.js').catch(() => {});
    }

    const installBtn = document.getElementById('installBtn');
    if (!installBtn) return;

    if (isRunningAsInstalledApp()) {
        installBtn.style.display = 'none';
        return;
    }

    window.addEventListener('beforeinstallprompt', (e) => {
        e.preventDefault();
        deferredInstallPrompt = e;
        installBtn.style.display = 'inline-flex';
    });

    installBtn.addEventListener('click', async () => {
        if (deferredInstallPrompt) {
            deferredInstallPrompt.prompt();
            const choice = await deferredInstallPrompt.userChoice;
            if (choice && choice.outcome === 'accepted') {
                installBtn.style.display = 'none';
            }
            deferredInstallPrompt = null;
            return;
        }

        if (window.location.protocol === 'file:') {
            showInstallMessage(
                'Para instalar o usar la base de datos, abre http://localhost:3000 (ejecuta npm start).'
            );
            return;
        }

        const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent);
        if (isIOS) {
            showInstallMessage('En Safari toca Compartir y luego "Añadir a pantalla de inicio".');
        } else {
            showInstallMessage(
                'Usa el icono de instalar en la barra de direcciones o el menú del navegador → Instalar aplicación.'
            );
        }
    });

    window.addEventListener('appinstalled', () => {
        installBtn.style.display = 'none';
        deferredInstallPrompt = null;
    });
}

// ---------- Inicialización según página ----------

document.addEventListener('DOMContentLoaded', async () => {
    setupPWA();
    setupPasswordToggles();

    const loginForm = document.getElementById('loginForm');
    const registroForm = document.getElementById('registroForm');
    const taskListEl = document.getElementById('taskList');

    // Si estamos en login o registro y ya hay sesión válida en el servidor, ir directo a tareas
    if (loginForm || registroForm) {
        const session = getSession();
        if (session && session.token && window.location.protocol !== 'file:') {
            try {
                await apiRequest('/api/auth/me');
                window.location.href = 'tareas.html';
                return;
            } catch {
                clearSession();
            }
        }
    }

    if (loginForm) {
        loginForm.addEventListener('submit', (e) => {
            e.preventDefault();
            login();
        });
        loginForm.addEventListener('input', hideAuthFeedback);
    }

    if (registroForm) {
        registroForm.addEventListener('submit', (e) => {
            e.preventDefault();
            registerUser();
        });
        registroForm.addEventListener('input', hideAuthFeedback);
    }

    if (taskListEl) {
        initTasksApp();
    }
});
