import { randomUUID } from 'node:crypto';

export interface EmailTemplate {
  id: string;
  name: string;
  subject?: string;
  html: string;
  text?: string;
  icon?: string;
  /** True for the built-in templates (otp, welcome, ...); they are shared and read-only. */
  system?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CreateTemplateInput {
  id?: string;
  name: string;
  subject?: string;
  html: string;
  text?: string;
  icon?: string;
}

export interface UpdateTemplateInput {
  name?: string;
  subject?: string | null;
  html?: string;
  text?: string | null;
  icon?: string | null;
}

/** Per-owner storage for user templates. The default keeps them in memory. */
export interface TemplateStore {
  list(ownerId: string): EmailTemplate[];
  get(ownerId: string, id: string): EmailTemplate | null;
  put(ownerId: string, template: EmailTemplate): void;
  delete(ownerId: string, id: string): boolean;
  count(ownerId: string): number;
}

export class TemplateError extends Error {
  readonly code: string;
  readonly statusCode: number;

  constructor(code: string, message: string, statusCode: number) {
    super(message);
    this.name = 'TemplateError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

export const TEMPLATE_LIMITS = {
  id: 80,
  name: 120,
  subject: 300,
  html: 200 * 1024,
  icon: 16,
  perOwner: 500,
} as const;

const TEMPLATE_ID_RE = /^[A-Za-z0-9_.-]+$/;

class MemoryTemplateStore implements TemplateStore {
  private readonly byOwner = new Map<string, Map<string, EmailTemplate>>();

  list(ownerId: string): EmailTemplate[] {
    return [...(this.byOwner.get(ownerId)?.values() ?? [])].map((t) => ({ ...t }));
  }

  get(ownerId: string, id: string): EmailTemplate | null {
    const tpl = this.byOwner.get(ownerId)?.get(id);
    return tpl ? { ...tpl } : null;
  }

  put(ownerId: string, template: EmailTemplate): void {
    let owned = this.byOwner.get(ownerId);
    if (!owned) {
      owned = new Map();
      this.byOwner.set(ownerId, owned);
    }
    owned.set(template.id, { ...template });
  }

  delete(ownerId: string, id: string): boolean {
    return this.byOwner.get(ownerId)?.delete(id) ?? false;
  }

  count(ownerId: string): number {
    return this.byOwner.get(ownerId)?.size ?? 0;
  }
}

export interface RenderTemplateResult {
  html: string;
  text: string;
  subject?: string;
}

export function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function htmlToPlainText(html: string): string {
  if (!html) return '';
  return html
    // Remove script and style tags and content
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
    .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, '')
    // Drop the decorative logo badge so the text part and inbox preview start with the content
    .replace(/<span\b[^>]*\bclass="[^"]*\blogo-badge\b[^"]*"[^>]*>[\s\S]*?<\/span>/gi, '')
    // Replace breaks and paragraphs with newlines
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n\n')
    .replace(/<\/tr>/gi, '\n')
    .replace(/<\/div>/gi, '\n')
    .replace(/<\/h[1-6]>/gi, '\n\n')
    .replace(/<hr\s*\/?>/gi, '\n---\n')
    // Remove remaining HTML tags
    .replace(/<[^>]+>/g, '')
    // Unescape common entities
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    // Normalize excess whitespace
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function substituteVariables(
  content: string,
  variables: Record<string, unknown> = {},
): string {
  // Triple curly braces {{{rawHtml}}} for unescaped insertion
  let result = content.replace(/\{\{\{([a-zA-Z0-9_.-]+)\}\}\}/g, (_match, key: string) => {
    const val = variables[key];
    return val !== undefined && val !== null ? String(val) : '';
  });

  // Double curly braces {{variable}} for safe HTML-escaped insertion
  result = result.replace(/\{\{([a-zA-Z0-9_.-]+)\}\}/g, (_match, key: string) => {
    const val = variables[key];
    return val !== undefined && val !== null ? escapeHtml(String(val)) : '';
  });

  return result;
}

/** Folds control characters (CR/LF included) to a space so a subject stays one header line. */
export function stripSubjectControls(subject: string): string {
  // eslint-disable-next-line no-control-regex
  return subject.replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').trim();
}

// Pre-built responsive HTML templates with inline styles (React Email inspiration)
const BASE_STYLE = `
  body { margin: 0; padding: 0; background-color: #090A0E; font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #F3F4F6; }
  .wrapper { box-sizing: border-box; width: 100%; max-width: 600px; margin: 0 auto; padding: 32px 16px; }
  .card { background-color: #111318; border: 1px solid #1C1F26; border-radius: 12px; padding: 32px 24px; box-shadow: 0 4px 20px rgba(0,0,0,0.4); }
  .header { display: flex; align-items: center; gap: 8px; margin-bottom: 24px; }
  .logo-badge { background: linear-gradient(135deg, #FF7A00, #FF9129); color: #000; font-weight: 800; font-size: 14px; padding: 4px 8px; border-radius: 6px; }
  .title { font-size: 20px; font-weight: 700; color: #F3F4F6; margin: 0 0 16px 0; }
  .text { font-size: 14px; line-height: 1.6; color: #9CA3AF; margin: 0 0 20px 0; }
  .btn { display: inline-block; background-color: #FF7A00; color: #000000; text-decoration: none; font-weight: 600; font-size: 14px; padding: 12px 24px; border-radius: 8px; margin: 8px 0; }
  .code-box { background-color: #161922; border: 1px solid #2A2F3D; border-radius: 8px; padding: 16px; font-family: ui-monospace, Menlo, Monaco, monospace; font-size: 24px; font-weight: 700; letter-spacing: 4px; text-align: center; color: #FF7A00; margin: 20px 0; }
  .footer { margin-top: 32px; font-size: 12px; color: #6B7280; text-align: center; line-height: 1.5; }
  .footer a { color: #9CA3AF; text-decoration: underline; }
`;

export const PREBUILT_TEMPLATES: Record<string, { name: string; subject: string; html: string }> = {
  welcome: {
    name: 'Welcome Onboarding',
    subject: 'Welcome to {{brandName}}',
    html: `<!DOCTYPE html><html><head><meta charset="utf-8"/><style>${BASE_STYLE}</style></head><body>
      <div class="wrapper">
        <div class="card">
          <div class="header"><span class="logo-badge">QUANTMAIL</span></div>
          <h1 class="title">Welcome, {{name}}!</h1>
          <p class="text">Your <b>{{brandName}}</b> account is now active.</p>
          <p class="text">Your mail, calendar, people and files are together in one place. You can also connect other accounts and create developer API keys from Settings.</p>
          <a href="{{actionUrl}}" class="btn">Open Your Mailbox</a>
          <div class="footer"><p>Sent by QuantMail. If you didn't create this account, please ignore this email.</p></div>
        </div>
      </div>
    </body></html>`,
  },

  otp: {
    name: 'One-Time Verification Code',
    subject: '{{code}} is your {{brandName}} verification code',
    html: `<!DOCTYPE html><html><head><meta charset="utf-8"/><style>${BASE_STYLE}</style></head><body>
      <div class="wrapper">
        <div class="card">
          <div class="header"><span class="logo-badge">QUANTMAIL</span></div>
          <h1 class="title">Verify your identity</h1>
          <p class="text">Use the verification code below to complete your login or operation. This code will expire in {{expiryMinutes}} minutes.</p>
          <div class="code-box">{{code}}</div>
          <p class="text" style="font-size:12px;">Never share this code with anyone. QuantMail staff will never ask for your verification code.</p>
          <div class="footer"><p>Sent securely via QuantMail. If you did not request this code, your account may be at risk.</p></div>
        </div>
      </div>
    </body></html>`,
  },

  'password-reset': {
    name: 'Password Reset',
    subject: 'Reset your {{brandName}} password',
    html: `<!DOCTYPE html><html><head><meta charset="utf-8"/><style>${BASE_STYLE}</style></head><body>
      <div class="wrapper">
        <div class="card">
          <div class="header"><span class="logo-badge">QUANTMAIL</span></div>
          <h1 class="title">Reset your password</h1>
          <p class="text">We received a request to reset the password for your account associated with <b>{{email}}</b>.</p>
          <p class="text">Click the button below to choose a new password. This link is single-use and will expire in {{expiryMinutes}} minutes.</p>
          <a href="{{resetUrl}}" class="btn">Reset Password</a>
          <div class="footer"><p>If you didn't request a password reset, you can safely ignore this email.</p></div>
        </div>
      </div>
    </body></html>`,
  },

  'quantgit-deploy': {
    name: 'QuantGit CI/CD Deploy Notification',
    subject: '{{statusIcon}} [{{repository}}] Deploy #{{buildNumber}} {{statusText}} on {{branch}}',
    html: `<!DOCTYPE html><html><head><meta charset="utf-8"/><style>${BASE_STYLE}</style></head><body>
      <div class="wrapper">
        <div class="card">
          <div class="header"><span class="logo-badge">QUANTGIT</span></div>
          <h1 class="title">Deploy #{{buildNumber}} {{statusText}}</h1>
          <p class="text">Repository: <b>{{repository}}</b><br/>Branch: <code>{{branch}}</code><br/>Commit: <code>{{commitSha}}</code> by {{author}}</p>
          <p class="text">Summary: {{commitMessage}}</p>
          <a href="{{deployUrl}}" class="btn">View Deployment Logs</a>
          <div class="footer"><p>Automated notification from QuantGit CI Engine.</p></div>
        </div>
      </div>
    </body></html>`,
  },

  'quantcloud-alert': {
    name: 'QuantCloud Infrastructure Alert',
    subject: '[ALERT] {{severity}}: {{alertTitle}} on {{resourceName}}',
    html: `<!DOCTYPE html><html><head><meta charset="utf-8"/><style>${BASE_STYLE}</style></head><body>
      <div class="wrapper">
        <div class="card" style="border-left: 4px solid #EF4444;">
          <div class="header"><span class="logo-badge" style="background:#EF4444;color:#fff;">QUANTCLOUD ALERT</span></div>
          <h1 class="title">{{alertTitle}}</h1>
          <p class="text">Severity: <b style="color:#EF4444;">{{severity}}</b><br/>Resource: <code>{{resourceName}}</code><br/>Region: {{region}}<br/>Triggered At: {{triggeredAt}}</p>
          <p class="text">{{description}}</p>
          <a href="{{dashboardUrl}}" class="btn" style="background:#EF4444;color:#fff;">View Mission Control</a>
          <div class="footer"><p>QuantCloud Ops Watcher. Alert Rule: {{ruleId}}</p></div>
        </div>
      </div>
    </body></html>`,
  },

  newsletter: {
    name: 'Newsletter / Digest',
    subject: '{{digestTitle}} — {{issueDate}}',
    html: `<!DOCTYPE html><html><head><meta charset="utf-8"/><style>${BASE_STYLE}</style></head><body>
      <div class="wrapper">
        <div class="card">
          <div class="header"><span class="logo-badge">QUANT DIGEST</span></div>
          <h1 class="title">{{digestTitle}}</h1>
          <p class="text" style="font-size:12px;color:#6B7280;">Published on {{issueDate}}</p>
          <div class="text">{{{contentHtml}}}</div>
          <div class="footer">
            <p>You received this because you are subscribed to {{brandName}} updates.</p>
            <p><a href="{{unsubscribeUrl}}">Unsubscribe</a></p>
          </div>
        </div>
      </div>
    </body></html>`,
  },
};

const DEFAULT_OWNER = 'developer';

function optionalText(value: unknown, field: string, max: number): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string') {
    throw new TemplateError('INVALID_TEMPLATE', `Template ${field} must be a string`, 400);
  }
  if (value.length > max) {
    throw new TemplateError('INVALID_TEMPLATE', `Template ${field} must be at most ${max} characters`, 400);
  }
  return value;
}

function requiredText(value: unknown, field: string, max: number): string {
  const text = optionalText(value, field, max)?.trim();
  if (!text) {
    throw new TemplateError('INVALID_TEMPLATE', `Template ${field} is required`, 400);
  }
  return text;
}

/**
 * Templates come in two kinds:
 * - system templates (PREBUILT_TEMPLATES): shared, read-only, used by the server itself
 *   for signup OTP and welcome mail;
 * - user templates: private to one owner, kept in a {@link TemplateStore}.
 * A user can never create, change or delete a system template id.
 */
export class EmailTemplateEngine {
  private readonly system = new Map<string, EmailTemplate>();
  private store: TemplateStore;

  constructor(store?: TemplateStore) {
    this.store = store ?? new MemoryTemplateStore();
    const now = new Date().toISOString();
    for (const [id, tpl] of Object.entries(PREBUILT_TEMPLATES)) {
      this.system.set(id, {
        id,
        name: tpl.name,
        subject: tpl.subject,
        html: tpl.html,
        text: htmlToPlainText(tpl.html),
        system: true,
        createdAt: now,
        updatedAt: now,
      });
    }
  }

  /** Swap the user-template storage (for example to the persistent SQLite store). */
  setStore(store: TemplateStore): void {
    this.store = store;
  }

  isSystemTemplate(id: string): boolean {
    return this.system.has(id);
  }

  createTemplate(input: CreateTemplateInput, ownerId: string = DEFAULT_OWNER): EmailTemplate {
    if (!input || typeof input !== 'object') {
      throw new TemplateError('INVALID_TEMPLATE', 'Template body must be a JSON object', 400);
    }
    const rawId = optionalText(input.id, 'id', TEMPLATE_LIMITS.id)?.trim();
    if (rawId && !TEMPLATE_ID_RE.test(rawId)) {
      throw new TemplateError('INVALID_TEMPLATE', 'Template id may only contain letters, digits, ".", "_" and "-"', 400);
    }
    const id = rawId || `tpl_${randomUUID()}`;
    if (this.system.has(id)) {
      throw new TemplateError('TEMPLATE_RESERVED', `Template id '${id}' is reserved for a system template`, 409);
    }
    const name = requiredText(input.name, 'name', TEMPLATE_LIMITS.name);
    const html = requiredText(input.html, 'html', TEMPLATE_LIMITS.html);
    const subject = optionalText(input.subject, 'subject', TEMPLATE_LIMITS.subject);
    const text = optionalText(input.text, 'text', TEMPLATE_LIMITS.html);
    const icon = optionalText(input.icon, 'icon', TEMPLATE_LIMITS.icon);

    const existing = this.store.get(ownerId, id);
    if (!existing && this.store.count(ownerId) >= TEMPLATE_LIMITS.perOwner) {
      throw new TemplateError('TEMPLATE_LIMIT', `At most ${TEMPLATE_LIMITS.perOwner} templates per account`, 400);
    }

    const now = new Date().toISOString();
    const template: EmailTemplate = {
      id,
      name,
      subject,
      html,
      text: text ?? htmlToPlainText(html),
      icon: icon || undefined,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    this.store.put(ownerId, template);
    return { ...template };
  }

  updateTemplate(id: string, patch: UpdateTemplateInput, ownerId: string = DEFAULT_OWNER): EmailTemplate {
    if (this.system.has(id)) {
      throw new TemplateError('TEMPLATE_READ_ONLY', `System template '${id}' cannot be changed`, 403);
    }
    const existing = this.store.get(ownerId, id);
    if (!existing) {
      throw new TemplateError('TEMPLATE_NOT_FOUND', `Template '${id}' not found`, 404);
    }
    if (!patch || typeof patch !== 'object') {
      throw new TemplateError('INVALID_TEMPLATE', 'Template body must be a JSON object', 400);
    }
    const next: EmailTemplate = { ...existing };
    if (patch.name !== undefined) next.name = requiredText(patch.name, 'name', TEMPLATE_LIMITS.name);
    if (patch.html !== undefined) {
      next.html = requiredText(patch.html, 'html', TEMPLATE_LIMITS.html);
      if (patch.text === undefined) next.text = htmlToPlainText(next.html);
    }
    if (patch.subject !== undefined) next.subject = optionalText(patch.subject, 'subject', TEMPLATE_LIMITS.subject);
    if (patch.text !== undefined) {
      next.text = optionalText(patch.text, 'text', TEMPLATE_LIMITS.html) ?? htmlToPlainText(next.html);
    }
    if (patch.icon !== undefined) next.icon = optionalText(patch.icon, 'icon', TEMPLATE_LIMITS.icon) || undefined;
    next.updatedAt = new Date().toISOString();
    this.store.put(ownerId, next);
    return { ...next };
  }

  /** The owner's own template first, then a system template. */
  getTemplate(id: string, ownerId: string = DEFAULT_OWNER): EmailTemplate | null {
    const own = this.store.get(ownerId, id);
    if (own) return own;
    const sys = this.system.get(id);
    return sys ? { ...sys } : null;
  }

  /** System templates followed by the owner's templates. */
  listTemplates(ownerId: string = DEFAULT_OWNER): EmailTemplate[] {
    return [...[...this.system.values()].map((t) => ({ ...t })), ...this.store.list(ownerId)];
  }

  /** Deletes one of the owner's templates. System templates throw 403. */
  deleteTemplate(id: string, ownerId: string = DEFAULT_OWNER): boolean {
    if (this.system.has(id)) {
      throw new TemplateError('TEMPLATE_READ_ONLY', `System template '${id}' cannot be deleted`, 403);
    }
    return this.store.delete(ownerId, id);
  }

  /**
   * Renders a template id (owner template first, then system) or, when no template
   * matches, treats the argument as raw HTML. Without an owner only system templates match.
   */
  render(
    templateIdOrHtml: string,
    variables: Record<string, unknown> = {},
    ownerId?: string,
  ): RenderTemplateResult {
    const tpl =
      (ownerId ? this.store.get(ownerId, templateIdOrHtml) : null) ?? this.system.get(templateIdOrHtml);
    if (tpl) {
      const renderedHtml = substituteVariables(tpl.html, variables);
      const renderedText = tpl.text
        ? substituteVariables(tpl.text, variables)
        : htmlToPlainText(renderedHtml);
      // The subject becomes a header: variable values must not be able to break the line.
      const renderedSubject = tpl.subject
        ? stripSubjectControls(substituteVariables(tpl.subject, variables))
        : undefined;

      return {
        html: renderedHtml,
        text: renderedText,
        subject: renderedSubject,
      };
    }

    // Direct HTML string
    const renderedHtml = substituteVariables(templateIdOrHtml, variables);
    return {
      html: renderedHtml,
      text: htmlToPlainText(renderedHtml),
    };
  }
}
