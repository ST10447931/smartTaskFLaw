const API_URL = window.location.origin;
const token = localStorage.getItem('token');

// Redirect to login if not authenticated
if (!token) {
    window.location.href = '/';
}

// Display user name
const user = JSON.parse(localStorage.getItem('user') || '{}');
document.getElementById('userName').innerHTML = `<i class="bi bi-person-circle"></i> ${user.firstName || user.username}`;

// API request helper
async function apiRequest(url, options = {}) {
    const response = await fetch(url, {
        ...options,
        headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`,
            ...options.headers
        }
    });
    
    if (response.status === 401) {
        localStorage.removeItem('token');
        localStorage.removeItem('user');
        window.location.href = '/';
        throw new Error('Unauthorized');
    }
    
    return response;
}

// Load tasks
async function loadTasks() {
    try {
        const response = await apiRequest(`${API_URL}/api/tasks`);
        const tasks = await response.json();
        renderTasks(tasks);
        loadStats();
    } catch (error) {
        console.error('Error loading tasks:', error);
    }
}

// Render tasks
function renderTasks(tasks) {
    const container = document.getElementById('tasksContainer');
    
    if (tasks.length === 0) {
        container.innerHTML = `<div class="text-center py-5 text-muted"><i class="bi bi-inbox fs-1"></i><p class="mt-2">No tasks yet. Add your first task!</p></div>`;
        return;
    }
    
    let html = '';
    tasks.forEach(task => {
        const priorityClass = task.priority === 'high' ? 'priority-high' : task.priority === 'medium' ? 'priority-medium' : 'priority-low';
        const priorityText = task.priority === 'high' ? '🔴 High' : task.priority === 'medium' ? '🟠 Medium' : '🟢 Low';
        const completedClass = task.completed ? 'task-completed' : '';
        
        html += `
            <div class="task-item ${completedClass}">
                <div class="d-flex align-items-center flex-grow-1">
                    <input type="checkbox" class="form-check-input toggle-task" data-id="${task.task_id}" ${task.completed ? 'checked' : ''}>
                    <span class="priority-badge ${priorityClass} ms-2">${priorityText}</span>
                    <span class="task-text">${escapeHtml(task.task_text)}</span>
                </div>
                <div>
                    <button class="btn btn-sm btn-outline-secondary edit-task me-1" data-id="${task.task_id}">✏️</button>
                    <button class="btn btn-sm btn-outline-danger delete-task" data-id="${task.task_id}">🗑️</button>
                </div>
            </div>
        `;
    });
    
    container.innerHTML = html;
    
    // Attach events
    document.querySelectorAll('.toggle-task').forEach(cb => {
        cb.addEventListener('change', (e) => toggleTask(parseInt(cb.dataset.id)));
    });
    document.querySelectorAll('.edit-task').forEach(btn => {
        btn.addEventListener('click', (e) => editTask(parseInt(btn.dataset.id)));
    });
    document.querySelectorAll('.delete-task').forEach(btn => {
        btn.addEventListener('click', (e) => deleteTask(parseInt(btn.dataset.id)));
    });
}

function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
}

// Load statistics
async function loadStats() {
    try {
        const response = await apiRequest(`${API_URL}/api/stats`);
        const stats = await response.json();
        document.getElementById('totalTasks').textContent = stats.total || 0;
        document.getElementById('completedTasks').textContent = stats.completed || 0;
        document.getElementById('pendingTasks').textContent = stats.pending || 0;
    } catch (error) {
        console.error('Error loading stats:', error);
    }
}

// Add task
document.getElementById('taskForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const taskText = document.getElementById('taskText').value.trim();
    const priority = document.getElementById('taskPriority').value;
    
    if (!taskText) return;
    
    try {
        await apiRequest(`${API_URL}/api/tasks`, {
            method: 'POST',
            body: JSON.stringify({ task_text: taskText, priority })
        });
        document.getElementById('taskForm').reset();
        loadTasks();
    } catch (error) {
        console.error('Error adding task:', error);
        alert('Failed to add task');
    }
});

// Toggle task completion
async function toggleTask(taskId) {
    try {
        const task = await apiRequest(`${API_URL}/api/tasks/${taskId}`, {
            method: 'PUT',
            body: JSON.stringify({ completed: true })
        });
        loadTasks();
    } catch (error) {
        console.error('Error toggling task:', error);
    }
}

// Edit task
async function editTask(taskId) {
    const tasks = await apiRequest(`${API_URL}/api/tasks`).then(res => res.json());
    const task = tasks.find(t => t.task_id === taskId);
    
    if (!task) return;
    
    const newText = prompt('Edit task:', task.task_text);
    if (newText && newText.trim()) {
        const newPriority = prompt('Set priority (high/medium/low):', task.priority);
        if (newPriority && ['high', 'medium', 'low'].includes(newPriority.toLowerCase())) {
            try {
                await apiRequest(`${API_URL}/api/tasks/${taskId}/edit`, {
                    method: 'PUT',
                    body: JSON.stringify({ task_text: newText, priority: newPriority.toLowerCase() })
                });
                loadTasks();
            } catch (error) {
                console.error('Error editing task:', error);
            }
        }
    }
}

// Delete task
async function deleteTask(taskId) {
    if (confirm('Delete this task?')) {
        try {
            await apiRequest(`${API_URL}/api/tasks/${taskId}`, {
                method: 'DELETE'
            });
            loadTasks();
        } catch (error) {
            console.error('Error deleting task:', error);
        }
    }
}

// Clear all tasks
document.getElementById('clearAllBtn')?.addEventListener('click', async () => {
    if (confirm('Delete ALL tasks? This cannot be undone!')) {
        try {
            await apiRequest(`${API_URL}/api/tasks/all`, {
                method: 'DELETE'
            });
            loadTasks();
        } catch (error) {
            console.error('Error clearing tasks:', error);
        }
    }
});

// Logout
document.getElementById('logoutBtn')?.addEventListener('click', () => {
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    window.location.href = '/';
});

// Initial load
loadTasks();