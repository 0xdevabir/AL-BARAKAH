page.tsx 451L cognitive
// /Users/mdabirhossain/Documents/WebDevelopment/AL-BARAKAH/web/store/src/app/login/page.tsx
§ function LoginPage (L37-L45)
export default function LoginPage() {
  const { api, user, ready: sessionReady } = useApi();
  const router = useRouter();
  const leaving = useRef(false);
  // Admins finish here too: a second step for their authenticator code, on this same page.
  const [twoFactor, setTwoFactor] = useState<null | { setup: { secret: string; otpauthUrl: string } | null }>(null);
  const twoFactorStarted = useRef(false);

§ function startTwoFactor(u (L46-L56)
  function startTwoFactor(u: { totpEnabled?: boolean }) {
    if (twoFactorStarted.current) return;
    twoFactorStarted.current = true;
    setError(null);
    setCode('');
    if (u.totpEnabled) return setTwoFactor({ setup: null });
    api
      .totpSetup()
      .then((setup) => setTwoFactor({ setup }))
      .catch(() => setTwoFactor({ setup: null }));
  }
// ... 2 lines omitted
§ function goOn(u (L59-L68)
  function goOn(u: { role: string; mfa?: boolean; totpEnabled?: boolean }, fallback: string) {
    if (u.role === 'ADMIN' && !u.mfa) return startTwoFactor(u);
    leaving.current = true;
    const next = nextParam();
    const portal = portalPath(u, next);
    if (!portal) return router.replace(next && !isPortalPath(next) ? next : fallback);
    const to = portalHref(portal);
    if (to.go) window.location.replace(to.href);
    else router.replace('/');
  }
// ... 50 lines omitted
§ function run(fn (L119-L129)
  async function run(fn: () => Promise<void>, fallback: string) {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(err instanceof ApiError ? { message: err.message, code: err.code } : { message: fallback });
    } finally {
      setBusy(false);
    }
  }
// ... 13 lines omitted
§ function function (L143-L150)
  const finish = () =>
    run(async () => {
      const u =
        mode === 'register'
          ? await api.register(normalized!, code, password, name.trim() || undefined)
          : await api.resetPassword(normalized!, code, password);
      goOn(u, '/account');
    }, 'Could not verify the code.');
// ... 24 lines omitted
§ function submit (L175-L181)
  function submit() {
    setPhoneTouched(true);
    if (busy || !ready) return;
    if (mode === 'login') void signIn();
    else if (!sent) void sendCode();
    else void finish();
  }
§ block block (L182-L447)

  const needsPassword = mode === 'login' || sent;
  const redirect = error?.code ? REDIRECTS[error.code] : undefined;
  const submitLabel = busy
    ? 'Please wait…'
    : mode === 'login'
      ? 'Sign in'
      : !sent
        ? 'Send code'
        : mode === 'register'
          ? 'Create account'
          : 'Save new password';

  if (twoFactor) {
    const { setup } = twoFactor;
    return (
      <div className="login-screen">
        <header className="login-head">
          <BrandLockup size={30} />
          <h1 className="title">{setup ? 'Set up two-step sign-in' : 'One more step'}</h1>
          <p className="muted">
            {setup
              ? 'Admin accounts need an authenticator app. Add this key to it, then enter the 6-digit code it shows.'
              : 'Open your authenticator app and enter the current code for BarakaBari.'}
          </p>
        </header>

        <form
          className="login-panel"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            if (!busy && code.length === 6) void verifyTwoFactor();
          }}
        >
          {setup && (
            <div className="field">
              Setup key
              <code className="login-secret">{setup.secret.replace(/(.{4})/g, '$1 ').trim()}</code>
              <div className="login-links">
                <button type="button" className="link-btn" onClick={() => void navigator.clipboard?.writeText(setup.secret)}>
                  Copy key
                </button>
                <a className="link-btn" href={setup.otpauthUrl}>
                  Open in authenticator
                </a>
              </div>
            </div>
          )}

          <label className="field">
            6-digit code
            <input
              className="input code-input"
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="••••••"
              maxLength={6}
              autoFocus
            />
          </label>

          {error && (
            <div className="login-error" role="alert">
              <p>{error.message}</p>
            </div>
          )}

          <button type="submit" className="btn primary block" disabled={busy || code.length !== 6}>
            {busy ? 'Please wait…' : 'Continue'}
          </button>

          <div className="login-links">
            {setup ? (
              <button type="button" className="link-btn" disabled={busy} onClick={() => setTwoFactor({ setup: null })}>
                I already set this up
              </button>
            ) : null}
            <button type="button" className="link-btn" disabled={busy} onClick={() => void switchAccount()}>
              Use another account
            </button>
          </div>
        </form>
      </div>
    );
  }

  return (
    <div className="login-screen">
      <header className="login-head">
        <BrandLockup size={30} />
        <h1 className="title">{COPY[mode].title}</h1>
        <p className="muted">
          {sent ? (
            <>
              We sent a 6-digit code to <strong>{normalized}</strong>.
            </>
          ) : (
            COPY[mode].blurb
          )}
        </p>
      </header>

      <form
        className="login-panel"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        {mode !== 'reset' && !sent && (
          <Segmented
            label="Sign in or create an account"
            value={mode}
            onChange={switchTo}
            options={[
              { value: 'login', label: 'Sign in' },
              { value: 'register', label: 'Create account' },
            ]}
          />
        )}

        <label className="field">
          Mobile number
          <input
            className="input"
            type="tel"
            value={phone}
            placeholder="01XXXXXXXXX"
            onChange={(e) => setPhone(e.target.value.replace(/[^\d+\s-]/g, ''))}
            onBlur={() => setPhoneTouched(true)}
            inputMode="tel"
            autoComplete="tel"
            autoFocus
            maxLength={16}
            disabled={sent}
            aria-invalid={phoneInvalid || undefined}
          />
          {phoneInvalid && <span className="field-hint bad">Enter a Bangladeshi mobile number, like 01712345678.</span>}
        </label>

        {sent && (
          <label className="field">
            6-digit code
            <input
              ref={codeRef}
              className="input code-input"
              value={code}
              onChange={(e) => {
                const v = e.target.value.replace(/\D/g, '').slice(0, 6);
                setCode(v);
                if (v.length === 6) passwordRef.current?.focus();
              }}
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="••••••"
              maxLength={6}
            />
          </label>
        )}

        {sent && mode === 'register' && (
          <label className="field">
            Your name <span className="field-opt">optional</span>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" maxLength={80} />
          </label>
        )}

        {needsPassword && (
          <div className="field">
            <div className="field-row">
              <label htmlFor="login-password">{mode === 'login' ? 'Password' : 'New password'}</label>
              {mode === 'login' && (
                <button type="button" className="link-btn" disabled={busy} onClick={() => switchTo('reset')}>
                  Forgot password?
                </button>
              )}
            </div>
            <div className="pw-wrap">
              <input
                ref={passwordRef}
                id="login-password"
                className="input"
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                maxLength={128}
              />
              <button
                type="button"
                className="pw-toggle"
                onClick={() => setShowPassword((s) => !s)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? 'Hide' : 'Show'}
              </button>
            </div>
            {mode !== 'login' && (
              <span className={`field-hint${password.length >= 8 ? ' ok' : ''}`}>
                {password.length >= 8 ? '✓ ' : ''}At least 8 characters.
              </span>
            )}
          </div>
        )}

        {error && (
          <div className="login-error" role="alert">
            <p>{error.message}</p>
            {redirect && redirect.mode !== mode && (
              <button type="button" className="link-btn" onClick={() => switchTo(redirect.mode)}>
                {redirect.label} →
              </button>
            )}
          </div>
        )}

        <button type="submit" className="btn primary block" disabled={busy || !ready}>
          {submitLabel}
        </button>

        {sent && (
          <div className="login-links">
            <button type="button" className="link-btn" disabled={busy || cooldown > 0} onClick={() => void sendCode()}>
              {cooldown > 0 ? `Resend code in ${cooldown}s` : 'Resend code'}
            </button>
            <button type="button" className="link-btn" disabled={busy} onClick={() => switchTo(mode)}>
              Change number
            </button>
          </div>
        )}

        {mode === 'reset' && !sent && (
          <div className="login-links">
            <button type="button" className="link-btn" disabled={busy} onClick={() => switchTo('login')}>
              ← Back to sign in
            </button>
          </div>
        )}
      </form>

      {mode === 'login' && (
        <div className="login-demo">
          <QuickDemo />
        </div>
      )}
    </div>
  );
}

/** The page that sent the visitor here, if it is one of ours. */
7/22 chunks shown (2569 tokens)
[lean-ctx] full source: read "/Users/mdabirhossain/Documents/WebDevelopment/AL-BARAKAH/web/store/src/app/login/page.tsx" directly (no MCP)  ·  or ctx_read("/Users/mdabirhossain/Documents/WebDevelopment/AL-BARAKAH/web/store/src/app/login/page.tsx", mode="full")
