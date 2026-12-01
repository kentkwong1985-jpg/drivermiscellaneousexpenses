import { useEffect, useState } from 'react';
import { setAuthToken, setUnauthorizedHandler } from './api/client';
import { LoginPage } from './pages/LoginPage';
import { DriverPortal } from './pages/DriverPortal';
import { AdminDashboard } from './pages/AdminDashboard';
import type { CurrentUser } from './types';

export default function App() {
  const [user, setUser] = useState<CurrentUser | null>(null);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setAuthToken(null);
      setUser(null);
    });
    return () => {
      setUnauthorizedHandler(null);
    };
  }, []);

  function handleLogout() {
    setAuthToken(null);
    setUser(null);
  }

  if (!user) {
    return <LoginPage onLoginSuccess={setUser} />;
  }

  if (user.userType === 'DRIVER') {
    return <DriverPortal user={user} onLogout={handleLogout} />;
  }

  return <AdminDashboard user={user} onLogout={handleLogout} />;
}
