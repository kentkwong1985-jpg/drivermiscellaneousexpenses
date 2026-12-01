import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import type { Request, Response, NextFunction } from 'express';
import { db } from './db.ts';

const JWT_SECRET = process.env.JWT_SECRET && process.env.JWT_SECRET.trim().length > 0
  ? process.env.JWT_SECRET
  : crypto.randomBytes(32).toString('hex');

export interface AuthTokenPayload {
  id: number;
  userType: 'DRIVER' | 'ADMIN_USER';
  username: string;
  role?: 'ADMIN' | 'REVIEWER';
}

export interface AuthenticatedDriver {
  id: number;
  userType: 'DRIVER';
  driver_code: string;
  name: string;
  username: string;
  status: 'ACTIVE' | 'DISABLED';
}

export interface AuthenticatedAdmin {
  id: number;
  userType: 'ADMIN_USER';
  display_name: string;
  username: string;
  role: 'ADMIN' | 'REVIEWER';
  status: 'ACTIVE' | 'DISABLED';
}

export type AuthenticatedUser = AuthenticatedDriver | AuthenticatedAdmin;

export interface AuthenticatedRequest extends Request {
  user?: AuthenticatedUser;
}

export function signAuthToken(payload: AuthTokenPayload): string {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: '12h' });
}

export function verifyAuthToken(token: string): AuthTokenPayload {
  return jwt.verify(token, JWT_SECRET) as AuthTokenPayload;
}

export function authenticate(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: '未登入或驗證憑證無效，請重新登入' });
    return;
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    res.status(401).json({ error: '未登入或驗證憑證無效，請重新登入' });
    return;
  }

  try {
    const decoded = verifyAuthToken(token);
    if (decoded.userType === 'DRIVER') {
      const driver = db
        .prepare('SELECT id, driver_code, name, username, status FROM drivers WHERE id = ?')
        .get(decoded.id) as Omit<AuthenticatedDriver, 'userType'> | undefined;

      if (!driver) {
        res.status(401).json({ error: '帳號不存在，請重新登入' });
        return;
      }
      if (driver.status === 'DISABLED') {
        res.status(403).json({ error: '帳號已停用，請聯繫管理員' });
        return;
      }
      req.user = { ...driver, userType: 'DRIVER' };
      next();
      return;
    }

    if (decoded.userType === 'ADMIN_USER') {
      const admin = db
        .prepare('SELECT id, display_name, username, role, status FROM admin_users WHERE id = ?')
        .get(decoded.id) as Omit<AuthenticatedAdmin, 'userType'> | undefined;

      if (!admin) {
        res.status(401).json({ error: '帳號不存在，請重新登入' });
        return;
      }
      if (admin.status === 'DISABLED') {
        res.status(403).json({ error: '帳號已停用，請聯繫管理員' });
        return;
      }
      req.user = { ...admin, userType: 'ADMIN_USER' };
      next();
      return;
    }

    res.status(401).json({ error: '無效的身分驗證類型' });
  } catch {
    res.status(401).json({ error: '登入憑證已過期或無效，請重新登入' });
  }
}

export function requireDriver(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  if (!req.user || req.user.userType !== 'DRIVER') {
    res.status(403).json({ error: '僅限司機帳號存取此功能' });
    return;
  }
  next();
}

export function requireAdminUser(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  if (!req.user || req.user.userType !== 'ADMIN_USER') {
    res.status(403).json({ error: '僅限後台管理人員存取此功能' });
    return;
  }
  next();
}

export function requireSuperAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  if (!req.user || req.user.userType !== 'ADMIN_USER' || req.user.role !== 'ADMIN') {
    res.status(403).json({ error: '權限不足，僅限超級管理員 (ADMIN) 操作' });
    return;
  }
  next();
}
