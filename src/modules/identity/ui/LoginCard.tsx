import { useState, type FormEvent, type ReactNode } from 'react';
import { Eye, EyeOff, Flame } from 'lucide-react';

export type LoginMode = 'login' | 'register' | 'reset';

export type LoginCardValues = {
  name: string;
  country: string;
  email: string;
  password: string;
  code: string;
  newsletter: boolean;
};

export type LoginCardProps = {
  mode: LoginMode;
  step: 'password' | 'code';
  message: { type: 'ok' | 'err'; text: string } | null;
  loading: boolean;
  values: LoginCardValues;
  countries: readonly string[];
  onChange: (patch: Partial<LoginCardValues>) => void;
  onModeChange: (mode: LoginMode) => void;
  onSubmit: (event: FormEvent) => void;
  onEditCredentials: () => void;
  /** Telegram and social sign-in, shown under the login form. */
  providers: ReactNode;
  /** 1 on `/?login`; lower where the card sits inside another page, such as `/connect/`. */
  headingLevel?: 1 | 2 | 3;
  /** Set when the guest was sent here from another site; the name and host come from the server, never from the URL. */
  signInFor?: SignInFor;
};

/**
 * The site the guest signs in for. `'unnamed'` keeps the neutral words and the place for the name while the server has
 * not answered, and after it failed to: the card never shows a name it did not get from the server.
 */
export type SignInFor = { name: string; host: string; method?: string } | 'unnamed';

const TITLES: Record<LoginMode, string> = {
  login: 'Вход в HearthPulse',
  register: 'Регистрация в HearthPulse',
  reset: 'Восстановление пароля',
};

const INTROS: Record<LoginMode, string> = {
  login: 'Один аккаунт для статистики, статей и конкурсов Манакоста.',
  register: 'Укажите имя, страну и пароль. Почту подтвердим кодом.',
  reset: 'Укажите почту, получите код и задайте новый пароль.',
};

function submitLabel(mode: LoginMode, step: LoginCardProps['step'], loading: boolean): string {
  if (loading) return 'Проверяем…';
  if (step === 'code') return mode === 'reset' ? 'Сменить пароль' : 'Войти';
  return mode === 'register' ? 'Создать аккаунт' : 'Получить код';
}

function PasswordInput({ label, value, onChange, autoComplete }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  autoComplete: 'current-password' | 'new-password';
}) {
  const [visible, setVisible] = useState(false);
  // The toggle sits beside the label, not in it: a button inside a label is invalid and joins the field's name.
  return (
    <div className="login-password-field">
      <label className="login-field">
        <span>{label}</span>
        <input type={visible ? 'text' : 'password'} value={value} onChange={event => onChange(event.target.value)} autoComplete={autoComplete} />
      </label>
      <button type="button" onClick={() => setVisible(current => !current)} aria-label={visible ? 'Скрыть пароль' : 'Показать пароль'}>
        {visible ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
      </button>
    </div>
  );
}

function CredentialFields({ mode, values, countries, onChange }: Pick<LoginCardProps, 'mode' | 'values' | 'countries' | 'onChange'>) {
  return (
    <>
      {mode === 'register' && (
        <>
          <label className="login-field">
            <span>Имя</span>
            <input type="text" value={values.name} onChange={event => onChange({ name: event.target.value })} autoComplete="name" />
          </label>
          <label className="login-field">
            <span>Страна</span>
            <select value={values.country} onChange={event => onChange({ country: event.target.value })} required>
              <option value="">Выберите страну</option>
              {countries.map(country => <option key={country} value={country}>{country}</option>)}
            </select>
          </label>
        </>
      )}
      <label className="login-field">
        <span>Почта</span>
        <input type="email" value={values.email} onChange={event => onChange({ email: event.target.value })} placeholder="name@example.com" autoComplete="email" autoFocus />
      </label>
      {mode !== 'reset' && (
        <PasswordInput
          label="Пароль"
          value={values.password}
          onChange={password => onChange({ password })}
          autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
        />
      )}
      {mode === 'register' && (
        <label className="login-consent">
          <input type="checkbox" checked={values.newsletter} onChange={event => onChange({ newsletter: event.target.checked })} />
          <span>Присылать новости, гайды и обновления HearthPulse на почту. Можно отключить в кабинете.</span>
        </label>
      )}
    </>
  );
}

function CodeFields({ mode, values, onChange, onEditCredentials }: Pick<LoginCardProps, 'mode' | 'values' | 'onChange' | 'onEditCredentials'>) {
  return (
    <>
      <p className="login-code-sent">
        Код отправлен на <b>{values.email}</b>. Если письма нет, проверьте папку «Спам».
      </p>
      <label className="login-field login-code-field">
        <span>Код из письма</span>
        <input
          type="text"
          inputMode="numeric"
          value={values.code}
          onChange={event => onChange({ code: event.target.value.replace(/\D/g, '').slice(0, 6) })}
          placeholder="000000"
          autoComplete="one-time-code"
          autoFocus
        />
      </label>
      {mode === 'reset' && (
        <PasswordInput label="Новый пароль" value={values.password} onChange={password => onChange({ password })} autoComplete="new-password" />
      )}
      <button type="button" onClick={onEditCredentials} className="login-link-button">Изменить почту или пароль</button>
    </>
  );
}

/**
 * Fixed rows, whatever the width: the lead words, then "для сайта <name>" (one line, the name is cut with an ellipsis),
 * then the host (whole), so the neutral card holds exactly the rows a named site fills in and nothing moves.
 */
function SignInForSite({ site }: { site: SignInFor }) {
  const named = site !== 'unnamed';
  const hostIsName = named && site.host === site.name;
  return (
    <div className="login-site">
      <p className="login-site__line">
        <span className="login-site__lead">Вход через hearthpulse.net</span>{' '}
        <span className="login-site__for">{named && <>для сайта{!hostIsName && <> <b>{site.name}</b></>}</>}</span>{' '}
        <span className="login-site__host">{named && (hostIsName ? site.host : `(${site.host})`)}</span>
      </p>
      <p className="login-site__note">Пароль вводится только на hearthpulse.net</p>
    </div>
  );
}

/** The signed-out `/?login` page: sign-in, registration and password reset. State stays in `LoginPanel`. */
export default function LoginCard(props: LoginCardProps) {
  const { mode, step, message, loading, onModeChange, headingLevel = 1, signInFor } = props;
  const Heading = `h${headingLevel}` as const;
  return (
    <div className="login-page">
      <section className="login-card" aria-labelledby="login-card-title">
        <div className="login-card__header">
          <div className="login-card__emblem" aria-hidden="true"><Flame size={30} /></div>
          <Heading id="login-card-title" className="login-card__title">{TITLES[mode]}</Heading>
          <p className="login-card__intro">{INTROS[mode]}</p>
        </div>
        {signInFor && <SignInForSite site={signInFor} />}
        {message && (
          <div className={`login-message login-message--${message.type}`} role={message.type === 'err' ? 'alert' : 'status'}>
            {message.text}
          </div>
        )}
        {step === 'password' && mode !== 'reset' && (
          <div className="login-mode-tabs" role="group" aria-label="Вход или регистрация">
            {(['login', 'register'] as const).map(item => (
              <button key={item} type="button" onClick={() => onModeChange(item)} className={`login-mode-tab${mode === item ? ' login-mode-tab-active' : ''}`} aria-pressed={mode === item}>
                {item === 'login' ? 'Вход' : 'Регистрация'}
              </button>
            ))}
          </div>
        )}
        <form onSubmit={props.onSubmit} className="login-form">
          {step === 'password' ? <CredentialFields {...props} /> : <CodeFields {...props} />}
          <button type="submit" className="login-submit" disabled={loading}>{submitLabel(mode, step, loading)}</button>
          {step === 'password' && <p className="login-hint">Пришлём на почту код из 6 цифр.</p>}
        </form>
        {step === 'password' && mode === 'login' && props.providers}
        {step === 'password' && mode !== 'register' && (
          <button type="button" onClick={() => onModeChange(mode === 'login' ? 'reset' : 'login')} className="login-link-button login-link-button--footer">
            {mode === 'login' ? 'Забыли пароль?' : 'Вернуться ко входу'}
          </button>
        )}
        <p className="login-legal">
          Продолжая, вы принимаете <a href="/terms/">условия использования</a> и <a href="/privacy/">политику конфиденциальности</a>.
        </p>
      </section>
    </div>
  );
}
