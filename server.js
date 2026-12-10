require('dotenv').config();

const crypto = require('crypto');
const path = require('path');
const express = require('express');
const mysql = require('mysql2/promise');

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const AUTH_SECRET = process.env.AUTH_SECRET || 'todolist_dev_secret_change_me';
const TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 días

const VALID_PRIORITIES = new Set(['baja', 'media', 'alta']);
const VALID_CATEGORIES = new Set(['Personal', 'Trabajo', 'Estudio', 'Hogar', 'Otro']);

// Pool de conexiones a MySQL
const pool = mysql.createPool({
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT) || 3306,
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'todolist_db',
    waitForConnections: true,
    connectionLimit: 10,
    dateStrings: ['DATE']
});

app.use(express.json());

// ---------- Utilidades de seguridad y formato ----------

function hashPassword(password) {
    const salt = crypto.randomBytes(16).toString('hex');
    const derived = crypto.scryptSync(password, salt, 64).toString('hex');
    return `${salt}:${derived}`;
}

function verifyPassword(password, storedHash) {
    if (!storedHash || !storedHash.includes(':')) return false;
    const [salt, keyHex] = storedHash.split(':');
    const keyBuf = Buffer.from(keyHex, 'hex');
    const derivedBuf = crypto.scryptSync(password, salt, 64);
    if (keyBuf.length !== derivedBuf.length) return false;
    return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

function signToken(payload) {
    const data = Buffer.from(
        JSON.stringify({ ...payload, exp: Date.now() + TOKEN_TTL_MS })
    ).toString('base64url');
    const signature = crypto
        .createHmac('sha256', AUTH_SECRET)
        .update(data)
        .digest('base64url');
    return `${data}.${signature}`;
}

function verifyToken(token) {
    if (!token || typeof token !== 'string' || !token.includes('.')) return null;
    const [data, signature] = token.split('.');
    const expectedSig = crypto
        .createHmac('sha256', AUTH_SECRET)
        .update(data)
        .digest('base64url');

    const sigBuf = Buffer.from(signature);
    const expBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
        return null;
    }

    try {
        const parsed = JSON.parse(Buffer.from(data, 'base64url').toString('utf8'));
        if (!parsed.exp || Date.now() > parsed.exp) return null;
        return parsed;
    } catch {
        return null;
    }
}

function mapTaskRow(row) {
    return {
        id: row.id,
        title: row.title,
        completed: Boolean(row.completed),
        priority: row.priority,
        category: row.category,
        dueDate: row.due_date || '',
        createdAt: row.created_at ? new Date(row.created_at).getTime() : Date.now()
    };
}

function sanitizeTaskFields(body) {
    const title = typeof body.title === 'string' ? body.title.trim().slice(0, 160) : '';
    const priority = VALID_PRIORITIES.has(body.priority) ? body.priority : 'media';
    const category = VALID_CATEGORIES.has(body.category) ? body.category : 'Personal';
    const dueDate =
        typeof body.dueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.dueDate)
            ? body.dueDate
            : null;
    const completed = body.completed ? 1 : 0;
    return { title, priority, category, dueDate, completed };
}

function formatDbError(err) {
    if (err.code === 'ECONNREFUSED') {
        return 'No se pudo conectar a MySQL. Verifica que MySQL Server esté encendido.';
    }
    if (err.code === 'ER_ACCESS_DENIED_ERROR') {
        return 'Usuario o contraseña de MySQL incorrectos en el archivo .env.';
    }
    if (err.code === 'ER_BAD_DB_ERROR') {
        return 'La base de datos no existe. Ejecuta schema.sql en MySQL Workbench.';
    }
    return 'Error interno del servidor al consultar MySQL.';
}

// Middleware de autenticación
async function requireAuth(req, res, next) {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;
    const payload = verifyToken(token);

    if (!payload || !payload.id) {
        return res.status(401).json({ error: 'Sesión inválida o expirada.' });
    }

    try {
        const [rows] = await pool.execute(
            'SELECT id, username FROM users WHERE id = ? LIMIT 1',
            [payload.id]
        );
        if (rows.length === 0) {
            return res.status(401).json({ error: 'Usuario no encontrado.' });
        }
        req.user = rows[0];
        next();
    } catch (err) {
        console.error('Auth DB error:', err.message);
        res.status(500).json({ error: formatDbError(err) });
    }
}

// ---------- Rutas de Salud ----------

app.get('/api/health', async (_req, res) => {
    try {
        await pool.query('SELECT 1');
        res.json({ ok: true, database: process.env.DB_NAME || 'todolist_db' });
    } catch (err) {
        res.status(503).json({ ok: false, error: formatDbError(err), code: err.code });
    }
});

// ---------- Rutas de Autenticación ----------

app.post('/api/auth/register', async (req, res) => {
    const rawUsername = typeof req.body.username === 'string' ? req.body.username.trim() : '';
    const password = typeof req.body.password === 'string' ? req.body.password : '';

    if (rawUsername.length < 2 || rawUsername.length > 80) {
        return res.status(400).json({ error: 'El usuario debe tener entre 2 y 80 caracteres.' });
    }
    if (password.length < 4) {
        return res.status(400).json({ error: 'La contraseña debe tener al menos 4 caracteres.' });
    }

    const usernameKey = rawUsername.toLowerCase();

    try {
        const [existing] = await pool.execute(
            'SELECT id FROM users WHERE username_key = ? LIMIT 1',
            [usernameKey]
        );
        if (existing.length > 0) {
            return res.status(409).json({ error: 'Ese nombre de usuario ya está registrado.' });
        }

        const passwordHash = hashPassword(password);
        const [result] = await pool.execute(
            'INSERT INTO users (username, username_key, password_hash) VALUES (?, ?, ?)',
            [rawUsername, usernameKey, passwordHash]
        );

        const user = { id: result.insertId, username: rawUsername };
        const token = signToken(user);
        res.status(201).json({ token, user });
    } catch (err) {
        console.error('Register error:', err.message);
        res.status(500).json({ error: formatDbError(err) });
    }
});

app.post('/api/auth/login', async (req, res) => {
    const rawUsername = typeof req.body.username === 'string' ? req.body.username.trim() : '';
    const password = typeof req.body.password === 'string' ? req.body.password : '';

    if (!rawUsername || !password) {
        return res.status(400).json({ error: 'Por favor completa tu usuario y contraseña.' });
    }

    const usernameKey = rawUsername.toLowerCase();

    try {
        const [rows] = await pool.execute(
            'SELECT id, username, password_hash FROM users WHERE username_key = ? LIMIT 1',
            [usernameKey]
        );

        if (rows.length === 0 || !verifyPassword(password, rows[0].password_hash)) {
            return res.status(401).json({ error: 'Usuario o contraseña incorrectos.' });
        }

        const user = { id: rows[0].id, username: rows[0].username };
        const token = signToken(user);
        res.json({ token, user });
    } catch (err) {
        console.error('Login error:', err.message);
        res.status(500).json({ error: formatDbError(err) });
    }
});

app.get('/api/auth/me', requireAuth, (req, res) => {
    res.json({ user: req.user });
});

// ---------- Rutas de Tareas ----------

app.get('/api/tasks', requireAuth, async (req, res) => {
    try {
        const [rows] = await pool.execute(
            `SELECT id, title, completed, priority, category, due_date, created_at
             FROM tasks
             WHERE user_id = ?
             ORDER BY created_at DESC, id DESC`,
            [req.user.id]
        );
        res.json({ tasks: rows.map(mapTaskRow) });
    } catch (err) {
        console.error('GET /api/tasks error:', err.message);
        res.status(500).json({ error: formatDbError(err) });
    }
});

app.post('/api/tasks', requireAuth, async (req, res) => {
    const { title, priority, category, dueDate, completed } = sanitizeTaskFields(req.body);
    if (!title) {
        return res.status(400).json({ error: 'El título de la tarea es obligatorio.' });
    }

    try {
        const [result] = await pool.execute(
            `INSERT INTO tasks (user_id, title, completed, priority, category, due_date)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [req.user.id, title, completed, priority, category, dueDate]
        );

        const [rows] = await pool.execute(
            `SELECT id, title, completed, priority, category, due_date, created_at
             FROM tasks
             WHERE id = ? AND user_id = ?`,
            [result.insertId, req.user.id]
        );

        res.status(201).json({ task: mapTaskRow(rows[0]) });
    } catch (err) {
        console.error('POST /api/tasks error:', err.message);
        res.status(500).json({ error: formatDbError(err) });
    }
});

app.post('/api/tasks/restore', requireAuth, async (req, res) => {
    const items = Array.isArray(req.body.tasks) ? req.body.tasks : [];
    if (items.length === 0) {
        return res.status(400).json({ error: 'No hay tareas para restaurar.' });
    }

    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();
        const restored = [];

        for (const item of items) {
            const { title, priority, category, dueDate, completed } = sanitizeTaskFields(item);
            if (!title) continue;

            const createdAtDate = item.createdAt ? new Date(Number(item.createdAt)) : new Date();
            const [result] = await conn.execute(
                `INSERT INTO tasks (user_id, title, completed, priority, category, due_date, created_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?)`,
                [req.user.id, title, completed, priority, category, dueDate, createdAtDate]
            );

            const [rows] = await conn.execute(
                `SELECT id, title, completed, priority, category, due_date, created_at
                 FROM tasks WHERE id = ?`,
                [result.insertId]
            );
            restored.push(mapTaskRow(rows[0]));
        }

        await conn.commit();
        res.status(201).json({ tasks: restored });
    } catch (err) {
        await conn.rollback();
        console.error('POST /api/tasks/restore error:', err.message);
        res.status(500).json({ error: formatDbError(err) });
    } finally {
        conn.release();
    }
});

app.put('/api/tasks/:id', requireAuth, async (req, res) => {
    const taskId = Number(req.params.id);
    if (!Number.isInteger(taskId) || taskId <= 0) {
        return res.status(400).json({ error: 'ID de tarea inválido.' });
    }

    const { title, priority, category, dueDate, completed } = sanitizeTaskFields(req.body);
    if (!title) {
        return res.status(400).json({ error: 'El título de la tarea es obligatorio.' });
    }

    try {
        const [result] = await pool.execute(
            `UPDATE tasks
             SET title = ?, completed = ?, priority = ?, category = ?, due_date = ?
             WHERE id = ? AND user_id = ?`,
            [title, completed, priority, category, dueDate, taskId, req.user.id]
        );

        if (result.affectedRows === 0) {
            return res.status(404).json({ error: 'Tarea no encontrada.' });
        }

        const [rows] = await pool.execute(
            `SELECT id, title, completed, priority, category, due_date, created_at
             FROM tasks
             WHERE id = ? AND user_id = ?`,
            [taskId, req.user.id]
        );

        res.json({ task: mapTaskRow(rows[0]) });
    } catch (err) {
        console.error('PUT /api/tasks/:id error:', err.message);
        res.status(500).json({ error: formatDbError(err) });
    }
});

app.delete('/api/tasks/completed', requireAuth, async (req, res) => {
    try {
        const [result] = await pool.execute(
            'DELETE FROM tasks WHERE user_id = ? AND completed = 1',
            [req.user.id]
        );
        res.json({ deletedCount: result.affectedRows });
    } catch (err) {
        console.error('DELETE /api/tasks/completed error:', err.message);
        res.status(500).json({ error: formatDbError(err) });
    }
});

app.delete('/api/tasks/:id', requireAuth, async (req, res) => {
    const taskId = Number(req.params.id);
    if (!Number.isInteger(taskId) || taskId <= 0) {
        return res.status(400).json({ error: 'ID de tarea inválido.' });
    }

    try {
        const [result] = await pool.execute(
            'DELETE FROM tasks WHERE id = ? AND user_id = ?',
            [taskId, req.user.id]
        );
        if (result.affectedRows === 0) {
            return res.status(404).json({ error: 'Tarea no encontrada.' });
        }
        res.json({ ok: true });
    } catch (err) {
        console.error('DELETE /api/tasks/:id error:', err.message);
        res.status(500).json({ error: formatDbError(err) });
    }
});

// ---------- Archivos estáticos del frontend ----------

app.get('/', (_req, res) => {
    res.redirect('/todolist.html');
});

app.use(express.static(path.join(__dirname)));

// ---------- Inicio del servidor ----------

async function startServer() {
    app.listen(PORT, async () => {
        console.log(`Servidor web iniciado en http://localhost:${PORT}`);
        try {
            await pool.query('SELECT 1');
            console.log(`Conectado correctamente a MySQL (${process.env.DB_NAME || 'todolist_db'})`);
        } catch (err) {
            console.warn(`Aviso MySQL: ${formatDbError(err)} (${err.code || err.message})`);
        }
    });
}

startServer();
