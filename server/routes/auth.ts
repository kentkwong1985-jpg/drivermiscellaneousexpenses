import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { db } from '../db.ts';
import { authenticate, signAuthToken, type AuthenticatedRequest } from '../auth.ts';

const router = Router();

interface DriverRow {
  id: number;
  driver_code: string;
  name: string;
  username: string;
  password_hash: string;
  status: 'ACTIVE' | 'DISABLED';
}

interface AdminRow {
  id: number;
  display_name: string;
  username: string;
  password_hash: string;
  role: 'ADMIN' | 'REVIEWER';
  status: 'ACTIVE' | 'DISABLED';
}

router.post('/driver/login', (req, res) => {
  const username = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!username || !password) {
    res.status(400).json({ error: '請輸入帳號與密碼' });
    return;
  }

  const driver = db
    .prepare('SELECT id, driver_code, name, username, password_hash, status FROM drivers WHERE username = ?')
    .get(username) as DriverRow | undefined;

  if (!driver || !bcrypt.compareSync(password, driver.password_hash)) {
    res.status(401).json({ error: '帳號或密碼錯誤' });
    return;
  }

  if (driver.status === 'DISABLED') {
    res.status(403).json({ error: '帳號已停用，請聯繫管理員' });
    return;
  }

  const token = signAuthToken({
    id: driver.id,
    userType: 'DRIVER',
    username: driver.username,
  });

  res.json({
    token,
    user: {
      id: driver.id,
      userType: 'DRIVER',
      driver_code: driver.driver_code,
      name: driver.name,
      username: driver.username,
      status: driver.status,
    },
  });
});

router.post('/admin/login', (req, res) => {
  const username = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!username || !password) {
    res.status(400).json({ error: '請輸入帳號與密碼' });
    return;
  }

  const admin = db
    .prepare('SELECT id, display_name, username, password_hash, role, status FROM admin_users WHERE username = ?')
    .get(username) as AdminRow | undefined;

  if (!admin || !bcrypt.compareSync(password, admin.password_hash)) {
    res.status(401).json({ error: '帳號或密碼錯誤' });
    return;
  }

  if (admin.status === 'DISABLED') {
    res.status(403).json({ error: '帳號已停用，請聯繫管理員' });
    return;
  }

  const token = signAuthToken({
    id: admin.id,
    userType: 'ADMIN_USER',
    username: admin.username,
    role: admin.role,
  });

  res.json({
    token,
    user: {
      id: admin.id,
      userType: 'ADMIN_USER',
      display_name: admin.display_name,
      username: admin.username,
      role: admin.role,
      status: admin.status,
    },
  });
});

router.get('/me', authenticate, (req: AuthenticatedRequest, res) => {
  res.json({ user: req.user });
});

router.post('/change-password', authenticate, (req: AuthenticatedRequest, res) => {
  const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
  const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

  if (!currentPassword || !newPassword) {
    res.status(400).json({ error: '請填寫目前密碼與新密碼' });
    return;
  }

  if (newPassword.length < 6) {
    res.status(400).json({ error: '新密碼長度至少需 6 個字元' });
    return;
  }

  if (currentPassword === newPassword) {
    res.status(400).json({ error: '新密碼不可與目前密碼相同' });
    return;
  }

  const user = req.user!;
  const newHash = bcrypt.hashSync(newPassword, 10);

  if (user.userType === 'DRIVER') {
    const row = db.prepare('SELECT password_hash FROM drivers WHERE id = ?').get(user.id) as { password_hash: string } | undefined;
    if (!row || !bcrypt.compareSync(currentPassword, row.password_hash)) {
      res.status(400).json({ error: '目前密碼不正確' });
      return;
    }
    db.prepare('UPDATE drivers SET password_hash = ? WHERE id = ?').run(newHash, user.id);
    res.json({ message: '密碼修改成功' });
    return;
  }

  const row = db.prepare('SELECT password_hash FROM admin_users WHERE id = ?').get(user.id) as { password_hash: string } | undefined;
  if (!row || !bcrypt.compareSync(currentPassword, row.password_hash)) {
    res.status(400).json({ error: '目前密碼不正確' });
    return;
  }
  db.prepare('UPDATE admin_users SET password_hash = ? WHERE id = ?').run(newHash, user.id);
  res.json({ message: '密碼修改成功' });
});

export default router;
