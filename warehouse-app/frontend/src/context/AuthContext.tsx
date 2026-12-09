import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import { canRole, type Perm, type Role } from '../lib/permissions';

interface AuthContextType {
  token: string | null;
  username: string | null;
  role: Role | null;
  login: (token: string, username: string, role?: Role) => void;
  logout: () => void;
  /** signed in with any role */
  isAdmin: boolean;
  isSignedIn: boolean;
  can: (perm: Perm) => boolean;
}

const AuthContext = createContext<AuthContextType | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [token, setToken] = useState<string | null>(localStorage.getItem('token'));
  const [username, setUsername] = useState<string | null>(localStorage.getItem('username'));
  // Sessions from before roles existed were admin logins
  const [role, setRole] = useState<Role | null>(
    localStorage.getItem('token') ? ((localStorage.getItem('role') as Role) || 'admin') : null);

  const login = (newToken: string, newUsername: string, newRole: Role = 'admin') => {
    localStorage.setItem('token', newToken);
    localStorage.setItem('username', newUsername);
    localStorage.setItem('role', newRole);
    setToken(newToken);
    setUsername(newUsername);
    setRole(newRole);
  };

  const logout = () => {
    localStorage.removeItem('token');
    localStorage.removeItem('username');
    localStorage.removeItem('role');
    setToken(null);
    setUsername(null);
    setRole(null);
  };

  const can = useCallback((perm: Perm) => canRole(token ? role : null, perm), [token, role]);

  return (
    <AuthContext.Provider value={{ token, username, role, login, logout, isAdmin: !!token, isSignedIn: !!token, can }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext)!;
