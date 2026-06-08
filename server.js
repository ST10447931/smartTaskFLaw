const express = require('express');
const bcrypt = require('bcryptjs');
const cors = require('cors');
const path = require('path');
require('dotenv').config();

const { promisePool, testConnection } = require('./db');
const { verifyToken, generateToken } = require('./auth');

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.static('public'));

// Test database connection on startup
testConnection();

// ============ AUTHENTICATION ROUTES ============

// Register new user
app.post('/api/register', async (req, res) => {
    const { username, email, password, firstName, lastName } = req.body;
    
    // Validation
    if (!username || !email || !password) {
        return res.status(400).json({ error: 'Username, email, and password required' });
    }
    
    if (password.length < 6) {
        return res.status(400).json({ error: 'Password must be at least 6 characters' });
    }
    
    try {
        // Check if user exists
        const [existing] = await promisePool.query(
            'SELECT user_id FROM users WHERE username = ? OR email = ?',
            [username, email]
        );
        
        if (existing.length > 0) {
            return res.status(409).json({ error: 'Username or email already exists' });
        }
        
        // Hash password
        const hashedPassword = await bcrypt.hash(password, 10);
        
        // Insert user
        const [result] = await promisePool.query(
            'INSERT INTO users (username, email, password_hash, first_name, last_name) VALUES (?, ?, ?, ?, ?)',
            [username, email, hashedPassword, firstName || null, lastName || null]
        );
        
        // Generate token
        const token = generateToken(result.insertId, username);
        
        res.status(201).json({
            message: 'User created successfully',
            token,
            user: {
                userId: result.insertId,
                username,
                email,
                firstName,
                lastName
            }
        });
        
    } catch (error) {
        console.error('Registration error:', error);
        res.status(500).json({ error: 'Server error during registration' });
    }
});

// Login user
app.post('/api/login', async (req, res) => {
    const { username, password } = req.body;
    
    if (!username || !password) {
        return res.status(400).json({ error: 'Username and password required' });
    }
    
    try {
        // Get user from database
        const [users] = await promisePool.query(
            'SELECT user_id, username, email, password_hash, first_name, last_name FROM users WHERE username = ? OR email = ?',
            [username, username]
        );
        
        if (users.length === 0) {
            return res.status(401).json({ error: 'Invalid username or password' });
        }
        
        const user = users[0];
        
        // Verify password
        const validPassword = await bcrypt.compare(password, user.password_hash);
        
        if (!validPassword) {
            return res.status(401).json({ error: 'Invalid username or password' });
        }
        
        // Update last login
        await promisePool.query(
            'UPDATE users SET last_login = NOW() WHERE user_id = ?',
            [user.user_id]
        );
        
        // Generate token
        const token = generateToken(user.user_id, user.username);
        
        res.json({
            message: 'Login successful',
            token,
            user: {
                userId: user.user_id,
                username: user.username,
                email: user.email,
                firstName: user.first_name,
                lastName: user.last_name
            }
        });
        
    } catch (error) {
        console.error('Login error:', error);
        res.status(500).json({ error: 'Server error during login' });
    }
});

// Verify token
app.get('/api/verify', verifyToken, async (req, res) => {
    try {
        const [users] = await promisePool.query(
            'SELECT user_id, username, email, first_name, last_name FROM users WHERE user_id = ?',
            [req.userId]
        );
        
        if (users.length === 0) {
            return res.status(404).json({ error: 'User not found' });
        }
        
        res.json({ valid: true, user: users[0] });
    } catch (error) {
        res.status(500).json({ error: 'Server error' });
    }
});

// ============ TASK ROUTES ============

// Get all tasks for logged-in user
app.get('/api/tasks', verifyToken, async (req, res) => {
    try {
        const [tasks] = await promisePool.query(
            `SELECT task_id, task_text, priority, completed, created_at 
             FROM tasks WHERE user_id = ? 
             ORDER BY created_at DESC`,
            [req.userId]
        );
        res.json(tasks);
    } catch (error) {
        console.error('Get tasks error:', error);
        res.status(500).json({ error: 'Failed to fetch tasks' });
    }
});

// Create new task
app.post('/api/tasks', verifyToken, async (req, res) => {
    const { task_text, priority } = req.body;
    
    if (!task_text || task_text.trim() === '') {
        return res.status(400).json({ error: 'Task text is required' });
    }
    
    try {
        const [result] = await promisePool.query(
            'INSERT INTO tasks (user_id, task_text, priority) VALUES (?, ?, ?)',
            [req.userId, task_text.trim(), priority || 'medium']
        );
        
        const [newTask] = await promisePool.query(
            `SELECT task_id, task_text, priority, completed, created_at 
             FROM tasks WHERE task_id = ?`,
            [result.insertId]
        );
        
        res.status(201).json(newTask[0]);
    } catch (error) {
        console.error('Create task error:', error);
        res.status(500).json({ error: 'Failed to create task' });
    }
});

// Update task (toggle complete)
app.put('/api/tasks/:id', verifyToken, async (req, res) => {
    const taskId = req.params.id;
    const { completed } = req.body;
    
    try {
        // Verify task belongs to user
        const [task] = await promisePool.query(
            'SELECT task_id FROM tasks WHERE task_id = ? AND user_id = ?',
            [taskId, req.userId]
        );
        
        if (task.length === 0) {
            return res.status(404).json({ error: 'Task not found' });
        }
        
        await promisePool.query(
            'UPDATE tasks SET completed = ? WHERE task_id = ?',
            [completed, taskId]
        );
        
        const [updatedTask] = await promisePool.query(
            `SELECT task_id, task_text, priority, completed, created_at 
             FROM tasks WHERE task_id = ?`,
            [taskId]
        );
        
        res.json(updatedTask[0]);
    } catch (error) {
        console.error('Update task error:', error);
        res.status(500).json({ error: 'Failed to update task' });
    }
});

// Edit task text and priority
app.put('/api/tasks/:id/edit', verifyToken, async (req, res) => {
    const taskId = req.params.id;
    const { task_text, priority } = req.body;
    
    try {
        const [task] = await promisePool.query(
            'SELECT task_id FROM tasks WHERE task_id = ? AND user_id = ?',
            [taskId, req.userId]
        );
        
        if (task.length === 0) {
            return res.status(404).json({ error: 'Task not found' });
        }
        
        await promisePool.query(
            'UPDATE tasks SET task_text = ?, priority = ? WHERE task_id = ?',
            [task_text, priority, taskId]
        );
        
        const [updatedTask] = await promisePool.query(
            `SELECT task_id, task_text, priority, completed, created_at 
             FROM tasks WHERE task_id = ?`,
            [taskId]
        );
        
        res.json(updatedTask[0]);
    } catch (error) {
        console.error('Edit task error:', error);
        res.status(500).json({ error: 'Failed to edit task' });
    }
});

// Delete task
app.delete('/api/tasks/:id', verifyToken, async (req, res) => {
    const taskId = req.params.id;
    
    try {
        const [result] = await promisePool.query(
            'DELETE FROM tasks WHERE task_id = ? AND user_id = ?',
            [taskId, req.userId]
        );
        
        if (result.affectedRows === 0) {
            return res.status(404).json({ error: 'Task not found' });
        }
        
        res.json({ message: 'Task deleted successfully' });
    } catch (error) {
        console.error('Delete task error:', error);
        res.status(500).json({ error: 'Failed to delete task' });
    }
});

// Delete all tasks for user
app.delete('/api/tasks/all', verifyToken, async (req, res) => {
    try {
        await promisePool.query('DELETE FROM tasks WHERE user_id = ?', [req.userId]);
        res.json({ message: 'All tasks deleted successfully' });
    } catch (error) {
        console.error('Delete all tasks error:', error);
        res.status(500).json({ error: 'Failed to delete tasks' });
    }
});

// Get task statistics
app.get('/api/stats', verifyToken, async (req, res) => {
    try {
        const [stats] = await promisePool.query(
            `SELECT 
                COUNT(*) as total,
                SUM(CASE WHEN completed = 1 THEN 1 ELSE 0 END) as completed,
                SUM(CASE WHEN completed = 0 THEN 1 ELSE 0 END) as pending
             FROM tasks WHERE user_id = ?`,
            [req.userId]
        );
        
        res.json({
            total: stats[0].total || 0,
            completed: stats[0].completed || 0,
            pending: stats[0].pending || 0
        });
    } catch (error) {
        console.error('Stats error:', error);
        res.status(500).json({ error: 'Failed to fetch stats' });
    }
});

// Health check
app.get('/api/health', (req, res) => {
    res.json({ status: 'Server running!', timestamp: new Date() });
});

// Serve HTML files
app.get('/dashboard', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'dashboard.html'));
});

app.get('*', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Start server
app.listen(PORT, async () => {
    console.log('\n========================================');
    console.log('   🚀 SmartTaskFlow Server Running');
    console.log('========================================');
    console.log(`   http://localhost:${PORT}`);
    console.log('========================================\n');
    
    // Test database connection
    await testConnection();
});