import { randomUUID } from 'node:crypto';

export interface EmailTemplate {
  id: string;
  name: string;
  subject?: string;
  html: string;
  text?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreateTemplateInput {
  id?: string;
  name: string;
  subject?: string;
  html: string;
  text?: string;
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

// Pre-built responsive HTML templates with inline styles (React Email inspiration)
const BASE_STYLE = `
  body { margin: 0; padding: 0; background-color: #090A0E; font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #F3F4F6; }
  .wrapper { width: 100%; max-width: 600px; margin: 0 auto; padding: 32px 16px; }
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
    subject: 'Welcome to {{brandName}} — Sovereign Email Engine',
    html: `<!DOCTYPE html><html><head><meta charset="utf-8"/><style>${BASE_STYLE}</style></head><body>
      <div class="wrapper">
        <div class="card">
          <div class="header"><span class="logo-badge">QUANTMAIL</span></div>
          <h1 class="title">Welcome, {{name}}!</h1>
          <p class="text">Your sovereign email account on <b>{{brandName}}</b> is now active and protected with end-to-end cryptographic integrity.</p>
          <p class="text">Explore your new 4-pane luxury Obsidian inbox, manage multi-account sync, and connect your developer API keys seamlessly.</p>
          <a href="{{actionUrl}}" class="btn">Open Your Mailbox</a>
          <div class="footer"><p>Sent securely via QuantMail Sovereign Engine. If you didn't create this account, please ignore this email.</p></div>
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

export class EmailTemplateEngine {
  private readonly templates = new Map<string, EmailTemplate>();

  constructor() {
    // Seed prebuilt templates
    for (const [id, tpl] of Object.entries(PREBUILT_TEMPLATES)) {
      const now = new Date().toISOString();
      this.templates.set(id, {
        id,
        name: tpl.name,
        subject: tpl.subject,
        html: tpl.html,
        text: htmlToPlainText(tpl.html),
        createdAt: now,
        updatedAt: now,
      });
    }
  }

  createTemplate(input: CreateTemplateInput): EmailTemplate {
    const id = input.id?.trim() || `tpl_${randomUUID()}`;
    const name = input.name.trim();
    if (!name) {
      throw new Error('Template name is required');
    }
    if (!input.html) {
      throw new Error('Template HTML is required');
    }

    const now = new Date().toISOString();
    const template: EmailTemplate = {
      id,
      name,
      subject: input.subject,
      html: input.html,
      text: input.text ?? htmlToPlainText(input.html),
      createdAt: now,
      updatedAt: now,
    };

    this.templates.set(id, template);
    return { ...template };
  }

  getTemplate(id: string): EmailTemplate | null {
    const tpl = this.templates.get(id);
    return tpl ? { ...tpl } : null;
  }

  listTemplates(): EmailTemplate[] {
    return Array.from(this.templates.values()).map((t) => ({ ...t }));
  }

  deleteTemplate(id: string): boolean {
    return this.templates.delete(id);
  }

  render(
    templateIdOrHtml: string,
    variables: Record<string, unknown> = {},
  ): RenderTemplateResult {
    const tpl = this.templates.get(templateIdOrHtml);
    if (tpl) {
      const renderedHtml = substituteVariables(tpl.html, variables);
      const renderedText = tpl.text
        ? substituteVariables(tpl.text, variables)
        : htmlToPlainText(renderedHtml);
      const renderedSubject = tpl.subject
        ? substituteVariables(tpl.subject, variables)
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
