import { useCallback, useEffect, useMemo, useState } from 'react';
import { adminDict, type AdminLang } from './i18n';
import { api, type ApiError, type AuditEntry } from './api';
import './styles.css';

type Phase = 'loading' | 'setup' | 'login' | 'totp' | 'recovery' | 'ready';

interface SessionInfo {
  email: string;
  displayName: string;
  roles: string[];
  permissions: string[];
}

const LANG_KEY = 'ldm_admin_lang';

export default function AdminApp() {
  const [lang, setLang] = useState<AdminLang>(() => {
    const stored = localStorage.getItem(LANG_KEY);
    return stored === 'ar' ? 'ar' : 'fr';
  });
  const dict = useMemo(() => adminDict(lang), [lang]);

  const [phase, setPhase] = useState<Phase>('loading');
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [attemptsLeft, setAttemptsLeft] = useState<number | null>(null);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = dict.dir;
    localStorage.setItem(LANG_KEY, lang);
  }, [lang, dict.dir]);

  const loadSession = useCallback(async () => {
    try {
      const data = await api.session();
      setSession({ ...data.admin, permissions: data.permissions });
      setPhase('ready');
    } catch {
      const status = await api.status().catch(() => ({ setupRequired: false }));
      setPhase(status.setupRequired ? 'setup' : 'login');
    }
  }, []);

  useEffect(() => {
    // Les mises à jour d'état ont lieu après l'attente réseau, jamais de façon synchrone.
    const timer = setTimeout(() => {
      void loadSession();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadSession]);

  const handleError = (err: unknown) => {
    const apiErr = err as ApiError;
    if (apiErr.status === 429) {
      setError(dict.login.locked);
      return;
    }
    if (apiErr.status === 401 && apiErr.message.toLowerCase().includes('tentatives')) {
      setError(dict.login.locked);
      return;
    }
    setError(apiErr.message || dict.common.error);
  };

  async function submitPassword(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api.login(email.trim(), password);
      setPassword('');
      setAttemptsLeft(null);
      setPhase('totp');
    } catch (err) {
      handleError(err);
      setAttemptsLeft((current) => (current === null ? 4 : Math.max(0, current - 1)));
    } finally {
      setBusy(false);
    }
  }

  async function submitTotp(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api.totp(code.trim());
      setCode('');
      await loadSession();
    } catch (err) {
      handleError(err);
      setPhase('login');
    } finally {
      setBusy(false);
    }
  }

  async function submitRecovery(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api.recovery(email.trim(), code.trim());
      setCode('');
      await loadSession();
    } catch (err) {
      handleError(err);
    } finally {
      setBusy(false);
    }
  }

  if (phase === 'loading') {
    return (
      <div className="ldm-admin" dir={dict.dir}>
        <div className="ldm-login-shell">
          <p>{dict.common.loading}</p>
        </div>
      </div>
    );
  }

  if (phase === 'setup') {
    return (
      <div className="ldm-admin" dir={dict.dir}>
        <div className="ldm-login-shell">
          <div className="ldm-login-card">
            <span className="ldm-badge-demo">{dict.demo}</span>
            <h1 className="ldm-admin-title" style={{ fontSize: '1.9rem', marginTop: '1rem' }}>
              {dict.appName}
            </h1>
            <p style={{ fontSize: '0.9rem', opacity: 0.7, marginTop: '0.5rem', lineHeight: 1.6 }}>
              {lang === 'fr'
                ? 'Aucun compte administrateur n’existe encore. Créez-le depuis votre terminal :'
                : 'لا يوجد حساب مسؤول بعد. أنشئه من الطرفية:'}
            </p>
            <pre className="ldm-mono" style={{ background: '#f4efe6', padding: '0.9rem', borderRadius: '0.75rem', marginTop: '0.75rem', direction: 'ltr' }}>
              npm run admin:create{'\n'}
              npm run admin:enroll-totp
            </pre>
            <p style={{ fontSize: '0.8rem', opacity: 0.6, marginTop: '0.75rem', lineHeight: 1.6 }}>
              {lang === 'fr'
                ? 'Le mot de passe est saisi par vous, en local, sans transiter par un service.'
                : 'كلمة المرور تُدخلها أنت محلياً، دون المرور بأي خدمة.'}
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (phase === 'login' || phase === 'totp' || phase === 'recovery') {
    return (
      <div className="ldm-admin" dir={dict.dir}>
        <div className="ldm-login-shell">
          <div className="ldm-login-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem' }}>
              <span className="ldm-badge-demo">{dict.demo}</span>
              <LanguageSwitch lang={lang} onChange={setLang} />
            </div>

            <h1 className="ldm-admin-title" style={{ fontSize: '2rem' }}>
              {phase === 'login' ? dict.login.title : phase === 'totp' ? dict.login.totpTitle : dict.login.recoveryTitle}
            </h1>
            <p style={{ fontSize: '0.85rem', opacity: 0.65, marginTop: '0.4rem', marginBottom: '1.5rem', lineHeight: 1.6 }}>
              {phase === 'login'
                ? dict.login.subtitle
                : phase === 'totp'
                  ? dict.login.totpSubtitle
                  : lang === 'fr'
                    ? 'Saisissez l’un des codes conservés hors ligne.'
                    : 'أدخل أحد الرموز المحفوظة خارج الجهاز.'}
            </p>

            {error && <div className="ldm-alert ldm-alert-error" role="alert">{error}</div>}

            {attemptsLeft !== null && phase === 'login' && (
              <div className="ldm-alert ldm-alert-info">
                {lang === 'fr'
                  ? `Tentatives restantes avant verrouillage : ${attemptsLeft}`
                  : `المحاولات المتبقية قبل القفل: ${attemptsLeft}`}
              </div>
            )}

            {phase === 'login' && (
              <form onSubmit={submitPassword} noValidate>
                <div className="ldm-field">
                  <label htmlFor="ldm-email">{dict.login.email}</label>
                  <input
                    id="ldm-email"
                    className="ldm-input"
                    type="email"
                    autoComplete="username"
                    dir="ltr"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                  />
                </div>
                <div className="ldm-field">
                  <label htmlFor="ldm-password">{dict.login.password}</label>
                  <input
                    id="ldm-password"
                    className="ldm-input"
                    type="password"
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                  />
                </div>
                <button className="ldm-btn ldm-btn-primary" disabled={busy || !email || !password}>
                  {busy ? dict.common.loading : dict.login.submit}
                </button>
              </form>
            )}

            {phase === 'totp' && (
              <form onSubmit={submitTotp} noValidate>
                <div className="ldm-field">
                  <label htmlFor="ldm-code">{dict.login.code}</label>
                  <input
                    id="ldm-code"
                    className="ldm-input ldm-mono"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    maxLength={6}
                    dir="ltr"
                    autoComplete="one-time-code"
                    autoFocus
                    value={code}
                    onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                    required
                  />
                </div>
                <button className="ldm-btn ldm-btn-primary" disabled={busy || code.length !== 6}>
                  {busy ? dict.common.loading : dict.login.verify}
                </button>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '0.9rem', gap: '0.5rem' }}>
                  <button
                    type="button"
                    className="ldm-btn ldm-btn-ghost"
                    style={{ flex: 1 }}
                    onClick={() => {
                      setPhase('login');
                      setCode('');
                      setError('');
                    }}
                  >
                    {dict.login.back}
                  </button>
                  <button
                    type="button"
                    className="ldm-btn ldm-btn-ghost"
                    style={{ flex: 1 }}
                    onClick={() => {
                      setPhase('recovery');
                      setCode('');
                      setError('');
                    }}
                  >
                    {dict.login.recovery}
                  </button>
                </div>
              </form>
            )}

            {phase === 'recovery' && (
              <form onSubmit={submitRecovery} noValidate>
                <div className="ldm-field">
                  <label htmlFor="ldm-recovery">{dict.login.recoveryCode}</label>
                  <input
                    id="ldm-recovery"
                    className="ldm-input ldm-mono"
                    dir="ltr"
                    autoComplete="one-time-code"
                    placeholder="XXXXX-XXXXX"
                    value={code}
                    onChange={(e) => setCode(e.target.value.toUpperCase())}
                    required
                  />
                </div>
                <button className="ldm-btn ldm-btn-primary" disabled={busy || code.length < 11}>
                  {busy ? dict.common.loading : dict.login.recoverySubmit}
                </button>
                <button
                  type="button"
                  className="ldm-btn ldm-btn-ghost"
                  style={{ width: '100%', marginTop: '0.75rem' }}
                  onClick={() => {
                    setPhase('totp');
                    setCode('');
                    setError('');
                  }}
                >
                  {dict.login.back}
                </button>
              </form>
            )}

            <p style={{ fontSize: '0.7rem', opacity: 0.45, marginTop: '1.5rem', lineHeight: 1.5 }}>{dict.login.demoWarn}</p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <Shell
      lang={lang}
      setLang={setLang}
      session={session}
      onLogout={async () => {
        await api.logout().catch(() => undefined);
        setSession(null);
        setPhase('login');
      }}
    />
  );
}

function LanguageSwitch({ lang, onChange }: { lang: AdminLang; onChange: (lang: AdminLang) => void }) {
  return (
    <div className="ldm-lang-switch" style={{ borderColor: 'rgba(28,22,17,0.2)' }}>
      <button aria-pressed={lang === 'fr'} onClick={() => onChange('fr')} style={{ color: lang === 'fr' ? '#1C1611' : 'rgba(28,22,17,0.6)' }}>
        FR
      </button>
      <button aria-pressed={lang === 'ar'} onClick={() => onChange('ar')} style={{ color: lang === 'ar' ? '#1C1611' : 'rgba(28,22,17,0.6)' }}>
        ع
      </button>
    </div>
  );
}

type View = 'dashboard' | 'security' | 'audit';

function Shell({
  lang,
  setLang,
  session,
  onLogout,
}: {
  lang: AdminLang;
  setLang: (lang: AdminLang) => void;
  session: SessionInfo | null;
  onLogout: () => Promise<void>;
}) {
  const dict = adminDict(lang);
  const [view, setView] = useState<View>('dashboard');

  return (
    <div className="ldm-admin" dir={dict.dir}>
      <div className="ldm-shell">
        <aside className="ldm-sidebar">
          <div className="ldm-sidebar-brand">
            <div className="ldm-admin-title" style={{ color: '#fff', fontSize: '1.35rem' }}>
              {dict.appName}
            </div>
            <div style={{ fontSize: '0.65rem', letterSpacing: '0.22em', textTransform: 'uppercase', color: '#C6A15B', marginTop: '0.25rem' }}>
              {dict.appSub}
            </div>
            <div style={{ marginTop: '0.9rem' }}>
              <LanguageSwitch lang={lang} onChange={setLang} />
            </div>
          </div>

          <nav style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
            <button aria-current={view === 'dashboard' ? 'page' : undefined} onClick={() => setView('dashboard')}>
              {dict.nav.dashboard}
            </button>
            <button aria-current={view === 'security' ? 'page' : undefined} onClick={() => setView('security')}>
              {dict.nav.security}
            </button>
            <button aria-current={view === 'audit' ? 'page' : undefined} onClick={() => setView('audit')}>
              {dict.nav.audit}
            </button>
          </nav>

          <div style={{ marginTop: 'auto', display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
            <a href="/" style={{ fontSize: '0.8rem' }}>
              ← {dict.nav.site}
            </a>
            <button onClick={() => void onLogout()} style={{ fontSize: '0.8rem' }}>
              {dict.nav.logout}
            </button>
            {session && (
              <div style={{ fontSize: '0.7rem', color: 'rgba(255,255,255,0.45)', padding: '0.5rem 0.9rem', lineHeight: 1.5 }}>
                {session.displayName}
                <br />
                <span dir="ltr">{session.email}</span>
              </div>
            )}
          </div>
        </aside>

        <main className="ldm-main">
          {view === 'dashboard' && <Dashboard lang={lang} dict={dict} session={session} />}
          {view === 'security' && <Security lang={lang} dict={dict} />}
          {view === 'audit' && <Audit lang={lang} dict={dict} />}
        </main>
      </div>
    </div>
  );
}

function Dashboard({ lang, dict, session }: { lang: AdminLang; dict: ReturnType<typeof adminDict>; session: SessionInfo | null }) {
  const [data, setData] = useState<Awaited<ReturnType<typeof api.dashboard>> | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api
      .dashboard()
      .then(setData)
      .catch((err: ApiError) => setError(err.message));
  }, []);

  if (error) return <div className="ldm-alert ldm-alert-error">{error}</div>;
  if (!data) return <p>{dict.common.loading}</p>;

  return (
    <>
      <h1 className="ldm-admin-title" style={{ fontSize: '2.2rem' }}>
        {dict.dash.title}
      </h1>

      <div className="ldm-alert ldm-alert-info" style={{ marginTop: '1.25rem' }}>
        <strong>{dict.dash.notice} — </strong>
        {dict.dash.phase2}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '0.9rem', marginTop: '0.5rem' }}>
        <div className="ldm-stat">
          <div style={{ fontSize: '0.7rem', letterSpacing: '0.12em', textTransform: 'uppercase', opacity: 0.55 }}>
            {dict.dash.totp}
          </div>
          <div style={{ marginTop: '0.4rem' }}>
            <span className={data.totp === 'enrolled' ? 'ldm-tag ldm-tag-ok' : 'ldm-tag'}>
              {data.totp === 'enrolled' ? dict.dash.totpOn : dict.dash.totpOff}
            </span>
          </div>
        </div>
        <div className="ldm-stat">
          <div style={{ fontSize: '0.7rem', letterSpacing: '0.12em', textTransform: 'uppercase', opacity: 0.55 }}>
            {dict.dash.recoveryCodes}
          </div>
          <div className="ldm-stat-value">{data.recoveryCodesRemaining}</div>
        </div>
        <div className="ldm-stat">
          <div style={{ fontSize: '0.7rem', letterSpacing: '0.12em', textTransform: 'uppercase', opacity: 0.55 }}>
            {dict.dash.auditEvents}
          </div>
          <div className="ldm-stat-value">{data.counters.auditEvents}</div>
        </div>
        <div className="ldm-stat">
          <div style={{ fontSize: '0.7rem', letterSpacing: '0.12em', textTransform: 'uppercase', opacity: 0.55 }}>
            {dict.dash.orders}
          </div>
          <div style={{ marginTop: '0.4rem' }}>
            <span className="ldm-tag">{dict.dash.disabled}</span>
          </div>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '1rem', marginTop: '1.25rem' }}>
        <section className="ldm-card">
          <h2 className="ldm-admin-title" style={{ fontSize: '1.35rem' }}>
            {dict.dash.account}
          </h2>
          <table className="ldm-table" style={{ marginTop: '0.75rem' }}>
            <tbody>
              <tr>
                <th>{dict.dash.account}</th>
                <td>{session?.displayName}</td>
              </tr>
              <tr>
                <th>{dict.login.email}</th>
                <td dir="ltr">{session?.email}</td>
              </tr>
              <tr>
                <th>{dict.dash.roles}</th>
                <td>{data.admin.roles.join(', ')}</td>
              </tr>
            </tbody>
          </table>
        </section>

        <section className="ldm-card">
          <h2 className="ldm-admin-title" style={{ fontSize: '1.35rem' }}>
            {dict.dash.sessionRules}
          </h2>
          <table className="ldm-table" style={{ marginTop: '0.75rem' }}>
            <tbody>
              <tr>
                <th>{dict.dash.absolute}</th>
                <td>{lang === 'fr' ? '8 heures' : '٨ ساعات'}</td>
              </tr>
              <tr>
                <th>{dict.dash.idle}</th>
                <td>{lang === 'fr' ? '30 minutes' : '٣٠ دقيقة'}</td>
              </tr>
              <tr>
                <th>{dict.dash.lockout}</th>
                <td>
                  5 {dict.dash.attempts} / 15 min
                </td>
              </tr>
            </tbody>
          </table>
        </section>

        <section className="ldm-card">
          <h2 className="ldm-admin-title" style={{ fontSize: '1.35rem' }}>
            {dict.dash.system}
          </h2>
          <table className="ldm-table" style={{ marginTop: '0.75rem' }}>
            <tbody>
              <tr>
                <th>{dict.dash.engine}</th>
                <td className="ldm-mono">{data.system.engine}</td>
              </tr>
              <tr>
                <th>{dict.dash.migrations}</th>
                <td className="ldm-mono">{data.system.migrations.join(', ')}</td>
              </tr>
              <tr>
                <th>{dict.dash.orders}</th>
                <td>{data.system.ordersEnabled ? 'ON' : dict.dash.disabled}</td>
              </tr>
            </tbody>
          </table>
        </section>
      </div>
    </>
  );
}

function Security({ lang, dict }: { lang: AdminLang; dict: ReturnType<typeof adminDict> }) {
  const [data, setData] = useState<Awaited<ReturnType<typeof api.sessions>> | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [passwords, setPasswords] = useState({ current: '', next: '', confirm: '' });
  const [codes, setCodes] = useState<string[] | null>(null);

  const refresh = useCallback(() => {
    api
      .sessions()
      .then(setData)
      .catch((err: ApiError) => setError(err.message));
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  async function changePassword(event: React.FormEvent) {
    event.preventDefault();
    setError('');
    setMessage('');
    try {
      await api.changePassword(passwords.current, passwords.next, passwords.confirm);
      setPasswords({ current: '', next: '', confirm: '' });
      setMessage(lang === 'fr' ? 'Mot de passe modifié.' : 'تم تغيير كلمة المرور.');
    } catch (err) {
      setError((err as ApiError).message);
    }
  }

  return (
    <>
      <h1 className="ldm-admin-title" style={{ fontSize: '2.2rem' }}>
        {dict.sec.title}
      </h1>
      {error && <div className="ldm-alert ldm-alert-error" style={{ marginTop: '1rem' }}>{error}</div>}
      {message && <div className="ldm-alert ldm-alert-ok" style={{ marginTop: '1rem' }}>{message}</div>}

      <section className="ldm-card" style={{ marginTop: '1.25rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem', flexWrap: 'wrap' }}>
          <h2 className="ldm-admin-title" style={{ fontSize: '1.35rem' }}>
            {dict.sec.sessions}
          </h2>
          <button
            className="ldm-btn ldm-btn-ghost"
            onClick={async () => {
              await api.revokeOthers();
              refresh();
            }}
          >
            {dict.sec.revokeOthers}
          </button>
        </div>
        {!data ? (
          <p>{dict.common.loading}</p>
        ) : data.sessions.length === 0 ? (
          <p style={{ opacity: 0.6, marginTop: '0.75rem' }}>{dict.sec.noSessions}</p>
        ) : (
          <table className="ldm-table" style={{ marginTop: '0.75rem' }}>
            <thead>
              <tr>
                <th>{dict.sec.created}</th>
                <th>{dict.sec.lastSeen}</th>
                <th>{dict.sec.expires}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {data.sessions
                .filter((session) => !session.revoked_at)
                .map((session) => (
                  <tr key={session.id}>
                    <td className="ldm-mono">
                      {new Date(session.created_at).toLocaleString(lang === 'fr' ? 'fr-FR' : 'ar-LY')}
                      {session.current && <span className="ldm-tag ldm-tag-ok" style={{ marginInlineStart: '0.5rem' }}>{dict.sec.current}</span>}
                    </td>
                    <td className="ldm-mono">{new Date(session.last_seen_at).toLocaleString(lang === 'fr' ? 'fr-FR' : 'ar-LY')}</td>
                    <td className="ldm-mono">{new Date(session.expires_at).toLocaleString(lang === 'fr' ? 'fr-FR' : 'ar-LY')}</td>
                    <td>
                      {!session.current && (
                        <button
                          className="ldm-btn ldm-btn-danger"
                          onClick={async () => {
                            await api.revokeSession(session.id);
                            refresh();
                          }}
                        >
                          {dict.sec.revoke}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        )}
      </section>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '1rem', marginTop: '1rem' }}>
        <section className="ldm-card">
          <h2 className="ldm-admin-title" style={{ fontSize: '1.35rem' }}>
            {dict.sec.password}
          </h2>
          <form onSubmit={changePassword} style={{ marginTop: '0.75rem' }}>
            <div className="ldm-field">
              <label htmlFor="cur">{dict.sec.currentPassword}</label>
              <input
                id="cur"
                className="ldm-input"
                type="password"
                autoComplete="current-password"
                value={passwords.current}
                onChange={(e) => setPasswords({ ...passwords, current: e.target.value })}
                required
              />
            </div>
            <div className="ldm-field">
              <label htmlFor="new">{dict.sec.newPassword}</label>
              <input
                id="new"
                className="ldm-input"
                type="password"
                autoComplete="new-password"
                value={passwords.next}
                onChange={(e) => setPasswords({ ...passwords, next: e.target.value })}
                required
              />
            </div>
            <div className="ldm-field">
              <label htmlFor="conf">{dict.sec.confirmPassword}</label>
              <input
                id="conf"
                className="ldm-input"
                type="password"
                autoComplete="new-password"
                value={passwords.confirm}
                onChange={(e) => setPasswords({ ...passwords, confirm: e.target.value })}
                required
              />
            </div>
            <button className="ldm-btn ldm-btn-primary" disabled={!passwords.current || !passwords.next}>
              {dict.sec.changePassword}
            </button>
          </form>
        </section>

        <section className="ldm-card">
          <h2 className="ldm-admin-title" style={{ fontSize: '1.35rem' }}>
            {dict.sec.recoveryTitle}
          </h2>
          <p style={{ fontSize: '0.85rem', opacity: 0.7, marginTop: '0.5rem', lineHeight: 1.6 }}>{dict.sec.recoveryDesc}</p>
          <p style={{ fontSize: '0.8rem', opacity: 0.55, marginTop: '0.5rem' }}>
            {dict.dash.recoveryCodes}: <strong>{data?.recoveryCodesRemaining ?? '—'}</strong>
          </p>
          <button
            className="ldm-btn ldm-btn-ghost"
            style={{ marginTop: '0.75rem' }}
            onClick={async () => {
              const result = await api.regenerateRecovery();
              setCodes(result.codes);
            }}
          >
            {dict.sec.regenerate}
          </button>
          {codes && (
            <div className="ldm-alert ldm-alert-info" style={{ marginTop: '0.9rem' }}>
              <strong>{dict.sec.recoveryWarning}</strong>
              <pre className="ldm-mono" style={{ marginTop: '0.5rem', direction: 'ltr', lineHeight: 1.8 }}>{codes.join('\n')}</pre>
            </div>
          )}
        </section>
      </div>
    </>
  );
}

function Audit({ lang, dict }: { lang: AdminLang; dict: ReturnType<typeof adminDict> }) {
  const [entries, setEntries] = useState<AuditEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async (before?: number) => {
    setLoading(true);
    try {
      const data = await api.audit(before);
      setEntries((current) => (before ? [...current, ...data.entries] : data.entries));
      setDone(data.entries.length < 50);
    } catch (err) {
      setError((err as ApiError).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(timer);
  }, [load]);

  if (error) return <div className="ldm-alert ldm-alert-error">{error}</div>;

  return (
    <>
      <h1 className="ldm-admin-title" style={{ fontSize: '2.2rem' }}>
        {dict.audit.title}
      </h1>
      <p style={{ fontSize: '0.8rem', opacity: 0.6, marginTop: '0.4rem' }}>{dict.audit.readOnly}</p>

      <section className="ldm-card" style={{ marginTop: '1.25rem' }}>
        {loading && entries.length === 0 ? (
          <p>{dict.common.loading}</p>
        ) : entries.length === 0 ? (
          <p style={{ opacity: 0.6 }}>{dict.audit.empty}</p>
        ) : (
          <table className="ldm-table">
            <thead>
              <tr>
                <th>{dict.audit.when}</th>
                <th>{dict.audit.who}</th>
                <th>{dict.audit.action}</th>
                <th>{dict.audit.entity}</th>
                <th>{dict.audit.summary}</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((entry) => (
                <tr key={entry.id}>
                  <td className="ldm-mono">{new Date(entry.occurred_at).toLocaleString(lang === 'fr' ? 'fr-FR' : 'ar-LY')}</td>
                  <td>{entry.actor_label ?? entry.actor_id ?? '—'}</td>
                  <td className="ldm-mono">{entry.action}</td>
                  <td className="ldm-mono">
                    {entry.entity_type}
                    {entry.entity_id ? `:${entry.entity_id.slice(0, 8)}` : ''}
                  </td>
                  <td>{entry.summary}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {!done && entries.length > 0 && (
          <button
            className="ldm-btn ldm-btn-ghost"
            style={{ marginTop: '1rem' }}
            onClick={() => void load(entries[entries.length - 1]?.id)}
            disabled={loading}
          >
            {loading ? dict.common.loading : dict.audit.more}
          </button>
        )}
      </section>
    </>
  );
}
