import { useState, type FormEvent } from 'react';
import { ArrowLeft, Fuel } from 'lucide-react';
import type { Role, User } from '../types/fuel';

interface AuthViewProps {
  users: readonly User[];
  onSignIn: (user: User) => void;
  onRegister: (user: User) => void;
  onBackToStore: () => void;
}

export function AuthView({
  users,
  onSignIn,
  onRegister,
  onBackToStore,
}: AuthViewProps) {
  const [isRegister, setIsRegister] = useState(false);
  const [name, setName] = useState('');
  const [role, setRole] = useState<Role>('staff');
  const [email, setEmail] = useState('boss@company.com');
  const [password, setPassword] = useState('123456');
  const [error, setError] = useState('');

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setError('');

    const trimmedEmail = email.trim().toLowerCase();
    if (isRegister) {
      if (!name.trim() || !trimmedEmail || password.length < 4) {
        setError('Please fill all fields (password must be at least 4 characters).');
        return;
      }
      if (users.some((u) => u.email.toLowerCase() === trimmedEmail)) {
        setError('An account with this email already exists.');
        return;
      }
      onRegister({
        id: `u-${Date.now()}`,
        name: name.trim(),
        email: trimmedEmail,
        pass: password,
        role,
      });
      return;
    }

    const found = users.find(
      (u) => u.email.toLowerCase() === trimmedEmail && u.pass === password
    );
    if (!found) {
      setError('Invalid email or password.');
      return;
    }
    onSignIn(found);
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#060B16] p-4 text-slate-100">
      <div className="w-full max-w-md space-y-5 rounded-2xl border border-slate-800 bg-[#0B1221] p-7">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 font-display text-xl font-bold text-white">
            <Fuel className="h-6 w-6 text-yellow-400" aria-hidden="true" />
            <span>Nahid AI Fuel Manager</span>
          </div>
          <p className="text-xs text-slate-400">
            {isRegister
              ? 'Create a local Boss or Pump Operator profile.'
              : 'Sign in to access your fleet fuel ledger.'}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          {isRegister && (
            <>
              <div>
                <label htmlFor="auth-name" className="block text-xs font-medium text-slate-300">
                  Full name
                </label>
                <input
                  id="auth-name"
                  type="text"
                  placeholder="e.g. Karim Rahman"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-700 bg-[#060B16] px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500"
                />
              </div>

              <div>
                <label htmlFor="auth-role" className="block text-xs font-medium text-slate-300">
                  Role
                </label>
                <select
                  id="auth-role"
                  value={role}
                  onChange={(e) => setRole(e.target.value as Role)}
                  className="mt-1 w-full rounded-xl border border-slate-700 bg-[#060B16] px-3.5 py-2.5 text-sm text-white"
                >
                  <option value="staff">Staff / Pump Operator</option>
                  <option value="boss">Company Boss</option>
                </select>
              </div>
            </>
          )}

          <div>
            <label htmlFor="auth-email" className="block text-xs font-medium text-slate-300">
              Email
            </label>
            <input
              id="auth-email"
              type="email"
              autoComplete="email"
              placeholder="boss@company.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-700 bg-[#060B16] px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500"
            />
          </div>

          <div>
            <label htmlFor="auth-password" className="block text-xs font-medium text-slate-300">
              Password
            </label>
            <input
              id="auth-password"
              type="password"
              autoComplete={isRegister ? 'new-password' : 'current-password'}
              placeholder="Password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-700 bg-[#060B16] px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500"
            />
          </div>

          {error && (
            <div role="alert" className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
              {error}
            </div>
          )}

          <button
            type="submit"
            className="w-full rounded-xl bg-blue-600 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-500"
          >
            {isRegister ? 'Create Account' : 'Sign In'}
          </button>
        </form>

        {!isRegister && (
          <div className="space-y-2 border-t border-slate-800 pt-4">
            <p className="text-xs text-slate-400">Quick demo fill (Password: 123456)</p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setEmail('boss@company.com');
                  setPassword('123456');
                }}
                className="rounded-lg border border-slate-700 bg-[#060B16] px-3 py-2 text-xs font-medium text-slate-200 transition-colors hover:border-blue-500"
              >
                Boss Account
              </button>
              <button
                type="button"
                onClick={() => {
                  setEmail('staff@company.com');
                  setPassword('123456');
                }}
                className="rounded-lg border border-slate-700 bg-[#060B16] px-3 py-2 text-xs font-medium text-slate-200 transition-colors hover:border-emerald-500"
              >
                Staff Account
              </button>
            </div>
          </div>
        )}

        <div className="flex items-center justify-between border-t border-slate-800 pt-4 text-xs">
          <button
            type="button"
            onClick={() => {
              setIsRegister((prev) => !prev);
              setError('');
            }}
            className="font-medium text-blue-400 hover:text-blue-300"
          >
            {isRegister ? 'Back to Sign In' : 'Create Boss / Staff Account'}
          </button>
          <button
            type="button"
            onClick={onBackToStore}
            className="inline-flex items-center gap-1 text-slate-400 hover:text-white"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            App Store
          </button>
        </div>
      </div>
    </div>
  );
}
