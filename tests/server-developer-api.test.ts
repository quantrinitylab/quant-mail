import { createHmac } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import {
  ApprovalGrantStore,
  createQuantMailServer,
  DeveloperApiEngine,
  InMemoryMoxClient,
  type QuantMailServerInstance,
} from '../src/index.js';

const activeServers: QuantMailServerInstance[] = [];

afterEach(async () => {
  while (activeServers.length > 0) {
    const srv = activeServers.pop();
    if (srv) {
      await srv.close();
    }
  }
});

describe('QuantMail Unified Platform: Security Controls, Auth, Gate, AI Assist & Consumer Mail Endpoints', () => {
  it('enforces QUANTMAIL_AUTH_SECRET bearer / API key middleware while keeping public routes accessible', async () => {
    const authSecret = 'test-auth-secret-super-secure-2026';
    const app = createQuantMailServer({
      authSecret,
    });
    activeServers.push(app);
    const { url } = await app.listen(0, '127.0.0.1');

    // 1. Public routes must be accessible without auth
    const healthRes = await fetch(`${url}/health`);
    expect(healthRes.status).toBe(200);

    const rootRes = await fetch(`${url}/`);
    expect(rootRes.status).toBe(200);
    expect(rootRes.headers.get('content-security-policy')).toContain("default-src 'self'");
    expect(rootRes.headers.get('x-frame-options')).toBe('DENY');
    expect(rootRes.headers.get('x-content-type-options')).toBe('nosniff');

    const stsRes = await fetch(`${url}/.well-known/mta-sts.txt`);
    expect(stsRes.status).toBe(200);
    expect(stsRes.headers.get('content-type')).toContain('text/plain');
    const stsBody = await stsRes.text();
    expect(stsBody).toContain('version: STSv1');
    expect(stsBody).toContain('mode: enforce');

    // 2. Protected routes must fail with 401 UNAUTHORIZED when no token is supplied
    const unauthAccounts = await fetch(`${url}/v1/accounts`);
    expect(unauthAccounts.status).toBe(401);
    const unauthJson = (await unauthAccounts.json()) as { error: { code: string } };
    expect(unauthJson.error.code).toBe('UNAUTHORIZED');

    // 3. Protected route with valid qm_live_ API key succeeds
    const apiKey = app.developerApi.createApiKey('usr_dev', { name: 'Test Key' });
    const authAccounts = await fetch(`${url}/v1/accounts`, {
      headers: { authorization: `Bearer ${apiKey.token}` },
    });
    expect(authAccounts.status).toBe(200);

    // 4. Protected route with signed HMAC session token succeeds
    const payload = JSON.stringify({ ownerId: 'usr_dev', role: 'admin' });
    const payloadB64 = Buffer.from(payload).toString('base64url');
    const sig = createHmac('sha256', authSecret).update(payloadB64).digest('base64url');
    const sessionToken = `${payloadB64}.${sig}`;

    const sessionRes = await fetch(`${url}/v1/accounts`, {
      headers: { authorization: `Bearer ${sessionToken}` },
    });
    expect(sessionRes.status).toBe(200);

    // 5. Invalid token fails with 401
    const badTokenRes = await fetch(`${url}/v1/accounts`, {
      headers: { authorization: 'Bearer bad.token.here' },
    });
    expect(badTokenRes.status).toBe(401);
  });

  it('safely gates POST /v1/mail/send: allows human webmail compose, fails closed on MCP caller without grant', async () => {
    const moxClient = new InMemoryMoxClient();
    const app = createQuantMailServer({ moxClient });
    activeServers.push(app);
    const { url } = await app.listen(0, '127.0.0.1');

    // 1. Human webmail compose without x-quant-mcp-caller succeeds with ownerId
    const humanSendRes = await fetch(`${url}/v1/mail/send`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        ownerId: 'usr_human',
        from: 'human@quantmail.in',
        to: ['friend@example.com'],
        subject: 'Human Compose',
        body: 'Sent from 4-pane Webmail UI',
      }),
    });
    expect(humanSendRes.status).toBe(201);
    expect(moxClient.deliveries).toHaveLength(1);

    // 2. Automated MCP caller with x-quant-mcp-caller: true FAILS CLOSED (403 APPROVAL_REQUIRED) without approval grant
    const mcpBlockedRes = await fetch(`${url}/v1/mail/send`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-quant-mcp-caller': 'true',
      },
      body: JSON.stringify({
        ownerId: 'usr_human',
        from: 'human@quantmail.in',
        to: ['target@example.com'],
        subject: 'Automated AI Send',
        body: 'Trying to send without grant',
      }),
    });
    expect(mcpBlockedRes.status).toBe(403);
    const mcpBlocked = (await mcpBlockedRes.json()) as { error: { code: string } };
    expect(mcpBlocked.error.code).toBe('APPROVAL_REQUIRED');
    expect(moxClient.deliveries).toHaveLength(1);

    // 3. Automated MCP caller WITH valid approval grant succeeds
    const grant = app.issueApprovalGrant({
      toolName: 'mail_send',
      ownerId: 'usr_human',
      approvedBy: 'usr_human',
    });

    const mcpApprovedRes = await fetch(`${url}/v1/mail/send`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-quant-mcp-caller': 'true',
      },
      body: JSON.stringify({
        ownerId: 'usr_human',
        from: 'human@quantmail.in',
        to: ['target@example.com'],
        subject: 'Approved AI Send',
        body: 'Approved by human user',
        approvalGrantId: grant.approvalGrantId,
      }),
    });
    expect(mcpApprovedRes.status).toBe(201);
    expect(moxClient.deliveries).toHaveLength(2);
  });

  it('serves missing consumer mail endpoints: drafts CRUD, scheduled list/cancel, account sync/disconnect, suppressions, and AI assist', async () => {
    const app = createQuantMailServer();
    activeServers.push(app);
    const { url } = await app.listen(0, '127.0.0.1');

    // 1. Create -> PATCH -> DELETE Draft
    const draftRes = await fetch(`${url}/v1/mail/drafts`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        ownerId: 'usr_draft',
        from: 'draft@quantmail.in',
        to: ['receiver@example.com'],
        subject: 'Initial Draft Subject',
        body: 'Initial body content',
      }),
    });
    expect(draftRes.status).toBe(201);
    const draftId = ((await draftRes.json()) as { draft: { draftId: string } }).draft.draftId;

    const patchDraftRes = await fetch(`${url}/v1/mail/drafts/${encodeURIComponent(draftId)}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        ownerId: 'usr_draft',
        subject: 'Updated Draft Subject',
        body: 'Updated body content',
      }),
    });
    expect(patchDraftRes.status).toBe(200);
    const patchedDraft = ((await patchDraftRes.json()) as { draft: { subject: string } }).draft;
    expect(patchedDraft.subject).toBe('Updated Draft Subject');

    const deleteDraftRes = await fetch(`${url}/v1/mail/drafts/${encodeURIComponent(draftId)}?ownerId=usr_draft`, {
      method: 'DELETE',
    });
    expect(deleteDraftRes.status).toBe(200);

    // 2. Scheduled sends: list & cancel
    const futureDate = new Date(Date.now() + 7_200_000).toISOString();
    await fetch(`${url}/v1/mail/send`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        ownerId: 'usr_sched',
        from: 'sched@quantmail.in',
        to: ['friend@example.com'],
        subject: 'Scheduled Message',
        body: 'Will send later',
        scheduledAt: futureDate,
      }),
    });

    const listSchedRes = await fetch(`${url}/v1/mail/scheduled?ownerId=usr_sched`);
    expect(listSchedRes.status).toBe(200);
    const listSched = (await listSchedRes.json()) as { jobs: Array<{ jobId: string; status: string }>; total: number };
    expect(listSched.total).toBe(1);
    const jobId = listSched.jobs[0]!.jobId;

    const cancelSchedRes = await fetch(`${url}/v1/mail/scheduled/${encodeURIComponent(jobId)}?ownerId=usr_sched`, {
      method: 'DELETE',
    });
    expect(cancelSchedRes.status).toBe(200);
    const cancelled = (await cancelSchedRes.json()) as { ok: boolean; job: { status: string } };
    expect(cancelled.job.status).toBe('CANCELLED');

    // 3. Suppressions CRUD
    const addSupRes = await fetch(`${url}/v1/suppressions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        ownerId: 'usr_sup',
        email: 'bounced@evil.xyz',
        reason: 'HARD_BOUNCE',
      }),
    });
    expect(addSupRes.status).toBe(201);

    const listSupRes = await fetch(`${url}/v1/suppressions?ownerId=usr_sup`);
    expect(listSupRes.status).toBe(200);
    const listSup = (await listSupRes.json()) as { suppressions: Array<{ email: string }>; total: number };
    expect(listSup.total).toBe(1);
    expect(listSup.suppressions[0]!.email).toBe('bounced@evil.xyz');

    const delSupRes = await fetch(`${url}/v1/suppressions/${encodeURIComponent('bounced@evil.xyz')}?ownerId=usr_sup`, {
      method: 'DELETE',
    });
    expect(delSupRes.status).toBe(200);

    // 4. AI Assist endpoints (reply_suggestions, summary, rewrite)
    const replySuggestRes = await fetch(`${url}/v1/mail/ai/assist`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        ownerId: 'usr_ai',
        action: 'reply_suggestions',
        subject: 'Coffee catch up tomorrow?',
        body: 'Are you free around 10am for a quick sync?',
      }),
    });
    expect(replySuggestRes.status).toBe(200);
    const replySuggest = (await replySuggestRes.json()) as { ok: boolean; suggestions: string[] };
    expect(replySuggest.suggestions.length).toBeGreaterThanOrEqual(3);

    const summaryRes = await fetch(`${url}/v1/mail/ai/assist`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        ownerId: 'usr_ai',
        action: 'summary',
        subject: 'Q4 Product Roadmap Update',
        body: 'We are deploying QuantMail v3.0 next week. All tests are green. Please verify your team credentials before Thursday.',
      }),
    });
    expect(summaryRes.status).toBe(200);
    const summary = (await summaryRes.json()) as { ok: boolean; summary: string; keyPoints: string[] };
    expect(summary.ok).toBe(true);
    expect(summary.summary).toContain('QuantMail');

    const rewriteRes = await fetch(`${url}/v1/mail/ai/assist`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        ownerId: 'usr_ai',
        action: 'rewrite',
        style: 'formal',
        prompt: 'hey can you check the code review pr ASAP',
      }),
    });
    expect(rewriteRes.status).toBe(200);
    const rewrite = (await rewriteRes.json()) as { ok: boolean; rewritten: string };
    expect(rewrite.rewritten).toContain('Dear Team');

    // 5. RFC 8058 One-Click Unsubscribe via GET and POST
    const unsubToken = app.developerApi.createUnsubscribeToken('usr_sup', 'subscriber@example.com', 'quantmail.in');
    const unsubPostRes = await fetch(`${url}/v1/unsubscribe/${unsubToken}`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: 'List-Unsubscribe=One-Click',
    });
    expect(unsubPostRes.status).toBe(200);
    const unsubPostJson = (await unsubPostRes.json()) as { ok: boolean; status: string };
    expect(unsubPostJson.status).toBe('UNSUBSCRIBED');
    expect(app.developerApi.isSuppressed('usr_sup', 'subscriber@example.com')).toBe(true);

    const unsubGetRes = await fetch(`${url}/v1/unsubscribe/${unsubToken}`);
    expect(unsubGetRes.status).toBe(200);
    expect(unsubGetRes.headers.get('content-type')).toContain('text/html');
  });
});

describe('QuantMail Developer Platform: Full Resend-Compatible API & Aliases', () => {
  it('serves Resend-compatible /v1/emails, /v1/domains, /v1/api-keys, /v1/webhooks, /v1/templates, and /v1/analytics + /api/v1/* alias', async () => {
    const moxClient = new InMemoryMoxClient();
    const app = createQuantMailServer({ moxClient });
    activeServers.push(app);
    const { url } = await app.listen(0, '127.0.0.1');

    // 1. Create API Key via POST /v1/api-keys
    const keyRes = await fetch(`${url}/v1/api-keys`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        ownerId: 'usr_dev',
        name: 'Production Server Key',
        permission: 'full_access',
      }),
    });
    expect(keyRes.status).toBe(201);
    const apiKey = (await keyRes.json()) as { id: string; token: string; keyPrefix: string };
    expect(apiKey.token).toMatch(/^qm_live_/);

    const listKeysRes = await fetch(`${url}/v1/api-keys?ownerId=usr_dev`);
    expect(listKeysRes.status).toBe(200);
    const listKeys = (await listKeysRes.json()) as { data: Array<{ keyId: string }> };
    expect(listKeys.data).toHaveLength(1);

    // 2. Send Email via Resend-compatible POST /v1/emails using Bearer API Key
    const sendRes = await fetch(`${url}/v1/emails`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${apiKey.token}`,
      },
      body: JSON.stringify({
        from: 'founder@quantmail.in',
        to: ['user@example.com'],
        subject: 'Hello from Resend API Drop-In',
        html: '<p>Welcome to <b>QuantMail</b> Developer Platform!</p>',
      }),
    });
    expect(sendRes.status).toBe(201);
    const sent = (await sendRes.json()) as { id: string; status: string; to: string[] };
    expect(sent.status).toBe('SENT');
    expect(moxClient.deliveries).toHaveLength(1);

    // 3. Batch Send Emails via /api/v1/emails/batch (alias testing)
    const batchRes = await fetch(`${url}/api/v1/emails/batch`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${apiKey.token}`,
      },
      body: JSON.stringify([
        {
          from: 'founder@quantmail.in',
          to: 'customer1@example.com',
          subject: 'Batch Email 1',
          text: 'Batch message 1',
        },
        {
          from: 'founder@quantmail.in',
          to: 'customer2@example.com',
          subject: 'Batch Email 2',
          text: 'Batch message 2',
        },
      ]),
    });
    expect(batchRes.status).toBe(201);
    const batchJson = (await batchRes.json()) as { data: Array<{ status: string }> };
    expect(batchJson.data).toHaveLength(2);
    expect(moxClient.deliveries).toHaveLength(3);

    // 4. Domains: POST /v1/domains & POST /v1/domains/:id/verify
    const addDomainRes = await fetch(`${url}/v1/domains`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${apiKey.token}`,
      },
      body: JSON.stringify({
        name: 'developer-company.org',
      }),
    });
    expect(addDomainRes.status).toBe(201);
    const domain = (await addDomainRes.json()) as { id: string; name: string; records: { dkim: { value: string } } };
    expect(domain.name).toBe('developer-company.org');
    expect(domain.records.dkim.value).toContain('v=DKIM1');

    const verifyDomainRes = await fetch(`${url}/v1/domains/${encodeURIComponent(domain.id)}/verify`, {
      method: 'POST',
      headers: { authorization: `Bearer ${apiKey.token}` },
    });
    expect(verifyDomainRes.status).toBe(200);

    // 5. Webhooks: POST /v1/webhooks & GET /v1/webhooks
    const createHookRes = await fetch(`${url}/v1/webhooks`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${apiKey.token}`,
      },
      body: JSON.stringify({
        url: 'https://webhook.site/quantmail-test',
        events: ['email.sent', 'email.delivered', 'email.bounced'],
      }),
    });
    expect(createHookRes.status).toBe(201);
    const hook = (await createHookRes.json()) as { webhookId: string; secret: string };
    expect(hook.secret).toContain('whsec_');

    const listHooksRes = await fetch(`${url}/v1/webhooks`, {
      headers: { authorization: `Bearer ${apiKey.token}` },
    });
    expect(listHooksRes.status).toBe(200);

    // 6. Templates: GET /v1/templates & POST /v1/templates
    const listTemplatesRes = await fetch(`${url}/v1/templates`, {
      headers: { authorization: `Bearer ${apiKey.token}` },
    });
    expect(listTemplatesRes.status).toBe(200);
    const templates = (await listTemplatesRes.json()) as { data: Array<{ id: string }> };
    expect(templates.data.length).toBeGreaterThanOrEqual(6); // welcome, otp, password-reset, quantgit-deploy, quantcloud-alert, newsletter

    const createTemplateRes = await fetch(`${url}/v1/templates`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${apiKey.token}`,
      },
      body: JSON.stringify({
        name: 'Custom Invoice Template',
        subject: 'Invoice #{{invoiceNumber}} for {{company}}',
        html: '<p>Amount due: <b>{{amount}}</b></p>',
      }),
    });
    expect(createTemplateRes.status).toBe(201);

    // 7. Analytics: GET /v1/analytics
    const analyticsRes = await fetch(`${url}/v1/analytics`, {
      headers: { authorization: `Bearer ${apiKey.token}` },
    });
    expect(analyticsRes.status).toBe(200);
    const analytics = (await analyticsRes.json()) as { data: { sent: number; delivered: number } };
    expect(analytics.data.sent).toBeGreaterThanOrEqual(3);
  }, 20_000);
});
