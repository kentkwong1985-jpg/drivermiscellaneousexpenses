import fs from 'fs';
import path from 'path';
import { Router } from 'express';
import { authenticate, type AuthenticatedRequest } from '../auth.ts';
import { UPLOADS_DIR } from '../db.ts';

const router = Router();
const SAFE_FILENAME_RE = /^[a-zA-Z0-9_-]+\.(jpg|jpeg|png|webp|gif)$/i;

router.get('/:filename', authenticate, (req: AuthenticatedRequest, res) => {
  const filename = String(req.params.filename || '');
  if (!SAFE_FILENAME_RE.test(filename)) {
    res.status(400).json({ error: '無效的檔案名稱' });
    return;
  }

  const resolvedPath = path.resolve(UPLOADS_DIR, filename);
  if (!resolvedPath.startsWith(UPLOADS_DIR + path.sep)) {
    res.status(403).json({ error: '禁止存取該路徑' });
    return;
  }

  if (!fs.existsSync(resolvedPath)) {
    res.status(404).json({ error: '找不到憑證圖片' });
    return;
  }

  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, max-age=3600');
  res.sendFile(resolvedPath);
});

export default router;
