/**
 * Extended GitHub MCP Tools (All Opt-In / OFF by Default)
 *
 * Bridges the remaining tool parity gap with GitHub's official MCP server:
 *  - GitHub Actions & CI/CD (`actions_list`, `actions_get`, `actions_run_trigger`, `get_job_logs`)
 *  - Code Scanning, Secret Scanning, Dependabot & Security Advisories
 *  - Gists, Projects v2, Discussions, Notifications, Governance (Rulesets & Custom Properties)
 *  - Labels, File Blame, Stargazers, Orgs, Repository Deletion
 *  - Advanced PR & Issue actions (auto-merge, reviewers, resolve review threads, reactions, comment edit/hide)
 *
 * Every tool registered here is OFF by default in `toolDefaults.ts` and requires
 * explicit opt-in via Settings -> Tool Permissions, API Key overrides, or `X-MCP-Toolsets`.
 */

import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/server";
import type { Octokit } from "@octokit/rest";
import {
  assertValidOwnerRepo,
  formatError,
  formatOptimizedResponse,
  getSessionContext,
  getToolAnnotations,
  makeRegistrar,
} from "./security.js";
import {
  filterItemsForLockdown,
  sanitizeUntrustedPayload,
} from "./sanitize.js";

import type { UserPreferences } from "./userSettings.js";

export interface ExtendedGitHubOptions {
  lockdown?: boolean;
  sanitizeUntrusted?: boolean;
  getPreferences?: () => UserPreferences;
}

function resolveTarget(
  owner: string | undefined,
  repo: string | undefined,
  sessionId: string,
): { owner: string; repo: string } {
  const ctx = getSessionContext(sessionId);
  const finalOwner = owner || ctx.owner;
  const finalRepo = repo || ctx.repo;
  if (!finalOwner || !finalRepo) {
    throw new Error(
      "Missing owner or repo. Pass them explicitly or call set_active_context first.",
    );
  }
  assertValidOwnerRepo(finalOwner, finalRepo);
  return { owner: finalOwner, repo: finalRepo };
}

export function registerExtendedGitHubTools(
  server: McpServer,
  octokit: Octokit,
  sessionId: string,
  registry: Record<string, any>,
  options: ExtendedGitHubOptions = {},
): void {
  const reg = makeRegistrar(server, registry, sessionId);
  const lockdown = Boolean(options.lockdown);
  const shouldSanitize = options.sanitizeUntrusted !== false;
  const clean = <T>(data: T): T =>
    shouldSanitize ? sanitizeUntrustedPayload(data) : data;

  // =========================================================================
  // 1. GitHub Actions & CI/CD
  // =========================================================================

  reg(
    "actions_list",
    {
      description:
        "List GitHub Actions workflows or recent workflow runs for a repository.",
      inputSchema: {
        owner: z.string().optional(),
        repo: z.string().optional(),
        kind: z.enum(["workflows", "runs"]).optional().default("runs"),
        branch: z.string().optional(),
        status: z.string().optional(),
        per_page: z.number().min(1).max(50).optional().default(15),
      },
      annotations: getToolAnnotations("actions_list"),
    },
    async (args: any) => {
      try {
        const { owner, repo } = resolveTarget(args.owner, args.repo, sessionId);
        if (args.kind === "workflows") {
          const res = await octokit.actions.listRepoWorkflows({
            owner,
            repo,
            per_page: args.per_page || 15,
          });
          return formatOptimizedResponse(
            clean(
              res.data.workflows.map((w) => ({
                id: w.id,
                name: w.name,
                path: w.path,
                state: w.state,
                url: w.html_url,
              })),
            ),
          );
        }
        const res = await octokit.actions.listWorkflowRunsForRepo({
          owner,
          repo,
          branch: args.branch,
          status: args.status as any,
          per_page: args.per_page || 15,
        });
        return formatOptimizedResponse(
          clean(
            res.data.workflow_runs.map((r) => ({
              id: r.id,
              name: r.name,
              branch: r.head_branch,
              event: r.event,
              status: r.status,
              conclusion: r.conclusion,
              created_at: r.created_at,
              url: r.html_url,
            })),
          ),
        );
      } catch (err) {
        return formatError(err);
      }
    },
  );

  reg(
    "actions_get",
    {
      description:
        "Get detailed status and jobs for a specific GitHub Actions workflow run.",
      inputSchema: {
        owner: z.string().optional(),
        repo: z.string().optional(),
        run_id: z.number().describe("Workflow run ID."),
      },
      annotations: getToolAnnotations("actions_get"),
    },
    async (args: any) => {
      try {
        const { owner, repo } = resolveTarget(args.owner, args.repo, sessionId);
        const [run, jobs] = await Promise.all([
          octokit.actions.getWorkflowRun({ owner, repo, run_id: args.run_id }),
          octokit.actions.listJobsForWorkflowRun({
            owner,
            repo,
            run_id: args.run_id,
            per_page: 30,
          }),
        ]);
        return formatOptimizedResponse(
          clean({
            id: run.data.id,
            name: run.data.name,
            status: run.data.status,
            conclusion: run.data.conclusion,
            branch: run.data.head_branch,
            sha: run.data.head_sha,
            url: run.data.html_url,
            jobs: jobs.data.jobs.map((j) => ({
              id: j.id,
              name: j.name,
              status: j.status,
              conclusion: j.conclusion,
              failedSteps: (j.steps || [])
                .filter((s) => s.conclusion === "failure")
                .map((s) => s.name),
            })),
          }),
        );
      } catch (err) {
        return formatError(err);
      }
    },
  );

  reg(
    "actions_run_trigger",
    {
      description:
        "Dispatch a workflow, rerun a workflow run (or failed jobs only), or cancel an active run.",
      inputSchema: {
        owner: z.string().optional(),
        repo: z.string().optional(),
        action: z.enum(["dispatch", "rerun", "rerun_failed", "cancel"]),
        workflow_id: z.union([z.string(), z.number()]).optional(),
        ref: z.string().optional().describe("Branch or tag for dispatch."),
        inputs: z.record(z.string(), z.string()).optional(),
        run_id: z.number().optional().describe("Run ID for rerun/cancel."),
      },
      annotations: getToolAnnotations("actions_run_trigger"),
    },
    async (args: any) => {
      try {
        const { owner, repo } = resolveTarget(args.owner, args.repo, sessionId);
        if (args.action === "dispatch") {
          if (!args.workflow_id || !args.ref) {
            throw new Error("dispatch requires workflow_id and ref.");
          }
          await octokit.actions.createWorkflowDispatch({
            owner,
            repo,
            workflow_id: args.workflow_id,
            ref: args.ref,
            inputs: args.inputs,
          });
          return formatOptimizedResponse({
            ok: true,
            message: `Dispatched workflow ${args.workflow_id} on ${args.ref}.`,
          });
        }
        if (!args.run_id) throw new Error(`${args.action} requires run_id.`);
        if (args.action === "rerun") {
          await octokit.actions.reRunWorkflow({ owner, repo, run_id: args.run_id });
        } else if (args.action === "rerun_failed") {
          await octokit.actions.reRunWorkflowFailedJobs({
            owner,
            repo,
            run_id: args.run_id,
          });
        } else {
          await octokit.actions.cancelWorkflowRun({
            owner,
            repo,
            run_id: args.run_id,
          });
        }
        return formatOptimizedResponse({
          ok: true,
          action: args.action,
          run_id: args.run_id,
        });
      } catch (err) {
        return formatError(err);
      }
    },
  );

  reg(
    "get_job_logs",
    {
      description:
        "Fetch the tail of logs for a GitHub Actions job (ideal for diagnosing CI failures).",
      inputSchema: {
        owner: z.string().optional(),
        repo: z.string().optional(),
        job_id: z.number().describe("Workflow job ID."),
        tail_lines: z.number().min(10).max(500).optional().default(120),
      },
      annotations: getToolAnnotations("get_job_logs"),
    },
    async (args: any) => {
      try {
        const { owner, repo } = resolveTarget(args.owner, args.repo, sessionId);
        const res = await octokit.actions.downloadJobLogsForWorkflowRun({
          owner,
          repo,
          job_id: args.job_id,
        });
        const raw =
          typeof res.data === "string"
            ? res.data
            : Buffer.isBuffer(res.data)
              ? res.data.toString("utf8")
              : String(res.data || "");
        const lines = raw.split(/\r?\n/);
        const tail = lines.slice(-(args.tail_lines || 120)).join("\n");
        return formatOptimizedResponse(
          {
            job_id: args.job_id,
            totalLines: lines.length,
            returnedLines: Math.min(lines.length, args.tail_lines || 120),
            logs: clean(tail),
          },
          10000,
        );
      } catch (err) {
        return formatError(err);
      }
    },
  );

  // =========================================================================
  // 2. Security Alerts (Code Scanning, Secret Scanning, Dependabot, Advisories)
  // =========================================================================

  reg(
    "list_code_scanning_alerts",
    {
      description: "List GitHub Code Scanning alerts for a repository.",
      inputSchema: {
        owner: z.string().optional(),
        repo: z.string().optional(),
        state: z.enum(["open", "closed", "dismissed", "fixed"]).optional(),
        severity: z.string().optional(),
        per_page: z.number().min(1).max(50).optional().default(20),
      },
      annotations: getToolAnnotations("list_code_scanning_alerts"),
    },
    async (args: any) => {
      try {
        const { owner, repo } = resolveTarget(args.owner, args.repo, sessionId);
        const res = await octokit.codeScanning.listAlertsForRepo({
          owner,
          repo,
          state: args.state,
          severity: args.severity as any,
          per_page: args.per_page || 20,
        });
        return formatOptimizedResponse(
          clean(
            res.data.map((a) => ({
              number: a.number,
              state: a.state,
              rule: a.rule?.id,
              severity: a.rule?.security_severity_level || a.rule?.severity,
              description: a.rule?.description,
              url: a.html_url,
            })),
          ),
        );
      } catch (err) {
        return formatError(err);
      }
    },
  );

  reg(
    "get_code_scanning_alert",
    {
      description: "Get a single GitHub Code Scanning alert by number.",
      inputSchema: {
        owner: z.string().optional(),
        repo: z.string().optional(),
        alert_number: z.number(),
      },
      annotations: getToolAnnotations("get_code_scanning_alert"),
    },
    async (args: any) => {
      try {
        const { owner, repo } = resolveTarget(args.owner, args.repo, sessionId);
        const res = await octokit.codeScanning.getAlert({
          owner,
          repo,
          alert_number: args.alert_number,
        });
        return formatOptimizedResponse(clean(res.data));
      } catch (err) {
        return formatError(err);
      }
    },
  );

  reg(
    "update_code_scanning_alert",
    {
      description: "Dismiss or reopen a GitHub Code Scanning alert.",
      inputSchema: {
        owner: z.string().optional(),
        repo: z.string().optional(),
        alert_number: z.number(),
        state: z.enum(["open", "dismissed"]),
        dismissed_reason: z
          .enum(["false positive", "won't fix", "used in tests"])
          .optional(),
        dismissed_comment: z.string().optional(),
      },
      annotations: getToolAnnotations("update_code_scanning_alert"),
    },
    async (args: any) => {
      try {
        const { owner, repo } = resolveTarget(args.owner, args.repo, sessionId);
        const res = await octokit.codeScanning.updateAlert({
          owner,
          repo,
          alert_number: args.alert_number,
          state: args.state,
          dismissed_reason: args.dismissed_reason,
          dismissed_comment: args.dismissed_comment,
        });
        return formatOptimizedResponse({
          number: res.data.number,
          state: res.data.state,
        });
      } catch (err) {
        return formatError(err);
      }
    },
  );

  reg(
    "list_secret_scanning_alerts",
    {
      description: "List GitHub Secret Scanning alerts for a repository.",
      inputSchema: {
        owner: z.string().optional(),
        repo: z.string().optional(),
        state: z.enum(["open", "resolved"]).optional(),
        per_page: z.number().min(1).max(50).optional().default(20),
      },
      annotations: getToolAnnotations("list_secret_scanning_alerts"),
    },
    async (args: any) => {
      try {
        const { owner, repo } = resolveTarget(args.owner, args.repo, sessionId);
        const res = await octokit.secretScanning.listAlertsForRepo({
          owner,
          repo,
          state: args.state,
          per_page: args.per_page || 20,
        });
        return formatOptimizedResponse(
          clean(
            res.data.map((a) => ({
              number: a.number,
              state: a.state,
              secret_type: a.secret_type_display_name || a.secret_type,
              resolution: a.resolution,
              url: a.html_url,
            })),
          ),
        );
      } catch (err) {
        return formatError(err);
      }
    },
  );

  reg(
    "get_secret_scanning_alert",
    {
      description: "Get details for a GitHub Secret Scanning alert (secret value redacted).",
      inputSchema: {
        owner: z.string().optional(),
        repo: z.string().optional(),
        alert_number: z.number(),
      },
      annotations: getToolAnnotations("get_secret_scanning_alert"),
    },
    async (args: any) => {
      try {
        const { owner, repo } = resolveTarget(args.owner, args.repo, sessionId);
        const res = await octokit.secretScanning.getAlert({
          owner,
          repo,
          alert_number: args.alert_number,
        });
        const { secret: _redacted, ...safe } = res.data as any;
        return formatOptimizedResponse(clean({ ...safe, secret: "[REDACTED]" }));
      } catch (err) {
        return formatError(err);
      }
    },
  );

  reg(
    "update_secret_scanning_alert",
    {
      description: "Resolve or reopen a GitHub Secret Scanning alert.",
      inputSchema: {
        owner: z.string().optional(),
        repo: z.string().optional(),
        alert_number: z.number(),
        state: z.enum(["open", "resolved"]),
        resolution: z
          .enum(["false_positive", "wont_fix", "revoked", "used_in_tests"])
          .optional(),
        resolution_comment: z.string().optional(),
      },
      annotations: getToolAnnotations("update_secret_scanning_alert"),
    },
    async (args: any) => {
      try {
        const { owner, repo } = resolveTarget(args.owner, args.repo, sessionId);
        const res = await octokit.secretScanning.updateAlert({
          owner,
          repo,
          alert_number: args.alert_number,
          state: args.state,
          resolution: args.resolution,
          resolution_comment: args.resolution_comment,
        });
        return formatOptimizedResponse({
          number: res.data.number,
          state: res.data.state,
        });
      } catch (err) {
        return formatError(err);
      }
    },
  );

  reg(
    "list_dependabot_alerts",
    {
      description: "List Dependabot vulnerability alerts for a repository.",
      inputSchema: {
        owner: z.string().optional(),
        repo: z.string().optional(),
        state: z.enum(["auto_dismissed", "dismissed", "fixed", "open"]).optional(),
        severity: z.string().optional(),
        per_page: z.number().min(1).max(50).optional().default(20),
      },
      annotations: getToolAnnotations("list_dependabot_alerts"),
    },
    async (args: any) => {
      try {
        const { owner, repo } = resolveTarget(args.owner, args.repo, sessionId);
        const res = await octokit.dependabot.listAlertsForRepo({
          owner,
          repo,
          state: args.state,
          severity: args.severity,
          per_page: args.per_page || 20,
        });
        return formatOptimizedResponse(
          clean(
            res.data.map((a) => ({
              number: a.number,
              state: a.state,
              package: a.dependency?.package?.name,
              ecosystem: a.dependency?.package?.ecosystem,
              severity: a.security_advisory?.severity,
              summary: a.security_advisory?.summary,
              url: a.html_url,
            })),
          ),
        );
      } catch (err) {
        return formatError(err);
      }
    },
  );

  reg(
    "get_dependabot_alert",
    {
      description: "Get a single Dependabot alert by number.",
      inputSchema: {
        owner: z.string().optional(),
        repo: z.string().optional(),
        alert_number: z.number(),
      },
      annotations: getToolAnnotations("get_dependabot_alert"),
    },
    async (args: any) => {
      try {
        const { owner, repo } = resolveTarget(args.owner, args.repo, sessionId);
        const res = await octokit.dependabot.getAlert({
          owner,
          repo,
          alert_number: args.alert_number,
        });
        return formatOptimizedResponse(clean(res.data));
      } catch (err) {
        return formatError(err);
      }
    },
  );

  reg(
    "update_dependabot_alert",
    {
      description: "Dismiss or reopen a Dependabot alert.",
      inputSchema: {
        owner: z.string().optional(),
        repo: z.string().optional(),
        alert_number: z.number(),
        state: z.enum(["open", "dismissed"]),
        dismissed_reason: z
          .enum([
            "fix_started",
            "inaccurate",
            "no_bandwidth",
            "not_used",
            "tolerable_risk",
          ])
          .optional(),
        dismissed_comment: z.string().optional(),
      },
      annotations: getToolAnnotations("update_dependabot_alert"),
    },
    async (args: any) => {
      try {
        const { owner, repo } = resolveTarget(args.owner, args.repo, sessionId);
        const res = await octokit.dependabot.updateAlert({
          owner,
          repo,
          alert_number: args.alert_number,
          state: args.state,
          dismissed_reason: args.dismissed_reason,
          dismissed_comment: args.dismissed_comment,
        });
        return formatOptimizedResponse({
          number: res.data.number,
          state: res.data.state,
        });
      } catch (err) {
        return formatError(err);
      }
    },
  );

  reg(
    "list_repository_security_advisories",
    {
      description: "List repository security advisories.",
      inputSchema: {
        owner: z.string().optional(),
        repo: z.string().optional(),
        state: z.enum(["triage", "draft", "published", "closed"]).optional(),
        per_page: z.number().min(1).max(50).optional().default(20),
      },
      annotations: getToolAnnotations("list_repository_security_advisories"),
    },
    async (args: any) => {
      try {
        const { owner, repo } = resolveTarget(args.owner, args.repo, sessionId);
        const res = await octokit.securityAdvisories.listRepositoryAdvisories({
          owner,
          repo,
          state: args.state,
          per_page: args.per_page || 20,
        });
        return formatOptimizedResponse(clean(res.data));
      } catch (err) {
        return formatError(err);
      }
    },
  );

  // =========================================================================
  // 3. Gists
  // =========================================================================

  reg(
    "list_gists",
    {
      description: "List GitHub Gists for the authenticated user or a specified username.",
      inputSchema: {
        username: z.string().optional(),
        per_page: z.number().min(1).max(50).optional().default(20),
      },
      annotations: getToolAnnotations("list_gists"),
    },
    async (args: any) => {
      try {
        const res = args.username
          ? await octokit.gists.listForUser({
              username: args.username,
              per_page: args.per_page || 20,
            })
          : await octokit.gists.list({ per_page: args.per_page || 20 });
        return formatOptimizedResponse(
          clean(
            res.data.map((g) => ({
              id: g.id,
              description: g.description,
              public: g.public,
              files: Object.keys(g.files || {}),
              url: g.html_url,
            })),
          ),
        );
      } catch (err) {
        return formatError(err);
      }
    },
  );

  reg(
    "get_gist",
    {
      description: "Get a GitHub Gist and its file contents by ID.",
      inputSchema: { gist_id: z.string() },
      annotations: getToolAnnotations("get_gist"),
    },
    async (args: any) => {
      try {
        const res = await octokit.gists.get({ gist_id: args.gist_id });
        return formatOptimizedResponse(clean(res.data), 8000);
      } catch (err) {
        return formatError(err);
      }
    },
  );

  reg(
    "create_gist",
    {
      description: "Create a new GitHub Gist.",
      inputSchema: {
        description: z.string().optional(),
        public: z.boolean().optional().default(false),
        files: z.record(z.string(), z.object({ content: z.string() })),
      },
      annotations: getToolAnnotations("create_gist"),
    },
    async (args: any) => {
      try {
        const res = await octokit.gists.create({
          description: args.description,
          public: Boolean(args.public),
          files: args.files,
        });
        return formatOptimizedResponse({
          id: res.data.id,
          url: res.data.html_url,
        });
      } catch (err) {
        return formatError(err);
      }
    },
  );

  reg(
    "update_gist",
    {
      description: "Update an existing GitHub Gist.",
      inputSchema: {
        gist_id: z.string(),
        description: z.string().optional(),
        files: z.record(z.string(), z.object({ content: z.string().optional() })).optional(),
      },
      annotations: getToolAnnotations("update_gist"),
    },
    async (args: any) => {
      try {
        const res = await octokit.gists.update({
          gist_id: args.gist_id,
          description: args.description,
          files: args.files,
        });
        return formatOptimizedResponse({
          id: res.data.id,
          url: res.data.html_url,
        });
      } catch (err) {
        return formatError(err);
      }
    },
  );

  // =========================================================================
  // 4. Notifications
  // =========================================================================

  reg(
    "list_notifications",
    {
      description: "List GitHub notifications for the authenticated user.",
      inputSchema: {
        all: z.boolean().optional().default(false),
        participating: z.boolean().optional().default(false),
        per_page: z.number().min(1).max(50).optional().default(20),
      },
      annotations: getToolAnnotations("list_notifications"),
    },
    async (args: any) => {
      try {
        const res = await octokit.activity.listNotificationsForAuthenticatedUser({
          all: Boolean(args.all),
          participating: Boolean(args.participating),
          per_page: args.per_page || 20,
        });
        return formatOptimizedResponse(
          clean(
            res.data.map((n) => ({
              id: n.id,
              repo: n.repository?.full_name,
              reason: n.reason,
              unread: n.unread,
              title: n.subject?.title,
              type: n.subject?.type,
              updated_at: n.updated_at,
            })),
          ),
        );
      } catch (err) {
        return formatError(err);
      }
    },
  );

  reg(
    "get_notification_details",
    {
      description: "Get details of a specific GitHub notification thread.",
      inputSchema: { thread_id: z.number() },
      annotations: getToolAnnotations("get_notification_details"),
    },
    async (args: any) => {
      try {
        const res = await octokit.activity.getThread({ thread_id: args.thread_id });
        return formatOptimizedResponse(clean(res.data));
      } catch (err) {
        return formatError(err);
      }
    },
  );

  reg(
    "dismiss_notification",
    {
      description: "Mark a GitHub notification thread as read or done.",
      inputSchema: { thread_id: z.number() },
      annotations: getToolAnnotations("dismiss_notification"),
    },
    async (args: any) => {
      try {
        await octokit.activity.markThreadAsRead({ thread_id: args.thread_id });
        return formatOptimizedResponse({ ok: true, thread_id: args.thread_id });
      } catch (err) {
        return formatError(err);
      }
    },
  );

  reg(
    "mark_all_notifications_read",
    {
      description: "Mark all GitHub notifications as read.",
      inputSchema: {},
      annotations: getToolAnnotations("mark_all_notifications_read"),
    },
    async () => {
      try {
        await octokit.activity.markNotificationsAsRead({});
        return formatOptimizedResponse({ ok: true });
      } catch (err) {
        return formatError(err);
      }
    },
  );

  // =========================================================================
  // 5. Discussions & Projects v2 (GraphQL)
  // =========================================================================

  reg(
    "list_discussions",
    {
      description: "List GitHub Discussions in a repository.",
      inputSchema: {
        owner: z.string().optional(),
        repo: z.string().optional(),
        first: z.number().min(1).max(30).optional().default(15),
      },
      annotations: getToolAnnotations("list_discussions"),
    },
    async (args: any) => {
      try {
        const { owner, repo } = resolveTarget(args.owner, args.repo, sessionId);
        const query = `query($owner: String!, $repo: String!, $first: Int!) {
          repository(owner: $owner, name: $repo) {
            discussions(first: $first, orderBy: {field: UPDATED_AT, direction: DESC}) {
              nodes { number title url createdAt author { login } category { name } }
            }
          }
        }`;
        const res: any = await octokit.request("POST /graphql", {
          query,
          variables: { owner, repo, first: args.first || 15 },
        });
        return formatOptimizedResponse(
          clean(res.data?.data?.repository?.discussions?.nodes || []),
        );
      } catch (err) {
        return formatError(err);
      }
    },
  );

  reg(
    "get_discussion",
    {
      description: "Get a specific GitHub Discussion and its recent comments.",
      inputSchema: {
        owner: z.string().optional(),
        repo: z.string().optional(),
        discussion_number: z.number(),
      },
      annotations: getToolAnnotations("get_discussion"),
    },
    async (args: any) => {
      try {
        const { owner, repo } = resolveTarget(args.owner, args.repo, sessionId);
        const query = `query($owner: String!, $repo: String!, $num: Int!) {
          repository(owner: $owner, name: $repo) {
            discussion(number: $num) {
              number title body url author { login }
              comments(first: 20) { nodes { id body createdAt author { login } } }
            }
          }
        }`;
        const res: any = await octokit.request("POST /graphql", {
          query,
          variables: { owner, repo, num: args.discussion_number },
        });
        return formatOptimizedResponse(
          clean(res.data?.data?.repository?.discussion || null),
        );
      } catch (err) {
        return formatError(err);
      }
    },
  );

  reg(
    "projects_list",
    {
      description: "List GitHub Projects v2 for a repository or user.",
      inputSchema: {
        owner: z.string().optional(),
        repo: z.string().optional(),
        first: z.number().min(1).max(30).optional().default(15),
      },
      annotations: getToolAnnotations("projects_list"),
    },
    async (args: any) => {
      try {
        const { owner, repo } = resolveTarget(args.owner, args.repo, sessionId);
        const query = `query($owner: String!, $repo: String!, $first: Int!) {
          repository(owner: $owner, name: $repo) {
            projectsV2(first: $first) {
              nodes { id number title closed url updatedAt }
            }
          }
        }`;
        const res: any = await octokit.request("POST /graphql", {
          query,
          variables: { owner, repo, first: args.first || 15 },
        });
        return formatOptimizedResponse(
          clean(res.data?.data?.repository?.projectsV2?.nodes || []),
        );
      } catch (err) {
        return formatError(err);
      }
    },
  );

  reg(
    "projects_get",
    {
      description: "Get a GitHub Project v2 by number including fields and items.",
      inputSchema: {
        owner: z.string().optional(),
        repo: z.string().optional(),
        project_number: z.number(),
      },
      annotations: getToolAnnotations("projects_get"),
    },
    async (args: any) => {
      try {
        const { owner, repo } = resolveTarget(args.owner, args.repo, sessionId);
        const query = `query($owner: String!, $repo: String!, $num: Int!) {
          repository(owner: $owner, name: $repo) {
            projectV2(number: $num) {
              id number title shortDescription closed url
              items(first: 25) {
                nodes { id type content { ... on Issue { number title state } ... on PullRequest { number title state } } }
              }
            }
          }
        }`;
        const res: any = await octokit.request("POST /graphql", {
          query,
          variables: { owner, repo, num: args.project_number },
        });
        return formatOptimizedResponse(
          clean(res.data?.data?.repository?.projectV2 || null),
        );
      } catch (err) {
        return formatError(err);
      }
    },
  );

  // =========================================================================
  // 6. Governance, Labels, Blame, Stargazers, Orgs, Delete Repo
  // =========================================================================

  reg(
    "repository_ruleset_read",
    {
      description: "List or inspect repository branch/tag rulesets.",
      inputSchema: {
        owner: z.string().optional(),
        repo: z.string().optional(),
        ruleset_id: z.number().optional(),
      },
      annotations: getToolAnnotations("repository_ruleset_read"),
    },
    async (args: any) => {
      try {
        const { owner, repo } = resolveTarget(args.owner, args.repo, sessionId);
        if (args.ruleset_id) {
          const res = await octokit.repos.getRepoRuleset({
            owner,
            repo,
            ruleset_id: args.ruleset_id,
          });
          return formatOptimizedResponse(clean(res.data));
        }
        const res = await octokit.repos.getRepoRulesets({ owner, repo });
        return formatOptimizedResponse(clean(res.data));
      } catch (err) {
        return formatError(err);
      }
    },
  );

  reg(
    "custom_properties_read",
    {
      description: "Read repository custom properties.",
      inputSchema: {
        owner: z.string().optional(),
        repo: z.string().optional(),
      },
      annotations: getToolAnnotations("custom_properties_read"),
    },
    async (args: any) => {
      try {
        const { owner, repo } = resolveTarget(args.owner, args.repo, sessionId);
        const res = await octokit.request("GET /repos/{owner}/{repo}/properties/values", { owner, repo });
        return formatOptimizedResponse(clean(res.data));
      } catch (err) {
        return formatError(err);
      }
    },
  );

  reg(
    "list_labels",
    {
      description: "List all labels in a repository.",
      inputSchema: {
        owner: z.string().optional(),
        repo: z.string().optional(),
        per_page: z.number().min(1).max(100).optional().default(50),
      },
      annotations: getToolAnnotations("list_labels"),
    },
    async (args: any) => {
      try {
        const { owner, repo } = resolveTarget(args.owner, args.repo, sessionId);
        const res = await octokit.issues.listLabelsForRepo({
          owner,
          repo,
          per_page: args.per_page || 50,
        });
        return formatOptimizedResponse(
          clean(
            res.data.map((l) => ({
              name: l.name,
              color: l.color,
              description: l.description,
            })),
          ),
        );
      } catch (err) {
        return formatError(err);
      }
    },
  );

  reg(
    "label_write",
    {
      description: "Create, update, or delete a repository label.",
      inputSchema: {
        owner: z.string().optional(),
        repo: z.string().optional(),
        action: z.enum(["create", "update", "delete"]),
        name: z.string(),
        new_name: z.string().optional(),
        color: z.string().optional().describe("6-char hex color without #."),
        description: z.string().optional(),
      },
      annotations: getToolAnnotations("label_write"),
    },
    async (args: any) => {
      try {
        const { owner, repo } = resolveTarget(args.owner, args.repo, sessionId);
        if (args.action === "create") {
          const res = await octokit.issues.createLabel({
            owner,
            repo,
            name: args.name,
            color: args.color,
            description: args.description,
          });
          return formatOptimizedResponse(res.data);
        }
        if (args.action === "update") {
          const res = await octokit.issues.updateLabel({
            owner,
            repo,
            name: args.name,
            new_name: args.new_name,
            color: args.color,
            description: args.description,
          });
          return formatOptimizedResponse(res.data);
        }
        await octokit.issues.deleteLabel({ owner, repo, name: args.name });
        return formatOptimizedResponse({ ok: true, deleted: args.name });
      } catch (err) {
        return formatError(err);
      }
    },
  );

  reg(
    "get_file_blame",
    {
      description: "Get line-by-line git blame history for a repository file via GraphQL.",
      inputSchema: {
        owner: z.string().optional(),
        repo: z.string().optional(),
        branch: z.string().optional().default("HEAD"),
        path: z.string(),
      },
      annotations: getToolAnnotations("get_file_blame"),
    },
    async (args: any) => {
      try {
        const { owner, repo } = resolveTarget(args.owner, args.repo, sessionId);
        const query = `query($owner: String!, $repo: String!, $expr: String!, $path: String!) {
          repository(owner: $owner, name: $repo) {
            object(expression: $expr) {
              ... on Commit {
                blame(path: $path) {
                  ranges {
                    startingLine endingLine
                    commit { oid abbreviatedOid messageHeadline committedDate author { name email } }
                  }
                }
              }
            }
          }
        }`;
        const res: any = await octokit.request("POST /graphql", {
          query,
          variables: {
            owner,
            repo,
            expr: args.branch || "HEAD",
            path: args.path,
          },
        });
        return formatOptimizedResponse(
          clean(res.data?.data?.repository?.object?.blame?.ranges || []),
        );
      } catch (err) {
        return formatError(err);
      }
    },
  );

  reg(
    "list_starred_repositories",
    {
      description: "List repositories starred by the authenticated user.",
      inputSchema: { per_page: z.number().min(1).max(50).optional().default(20) },
      annotations: getToolAnnotations("list_starred_repositories"),
    },
    async (args: any) => {
      try {
        const res = await octokit.activity.listReposStarredByAuthenticatedUser({
          per_page: args.per_page || 20,
        });
        return formatOptimizedResponse(
          clean(
            res.data.map((r: any) => ({
              full_name: r.full_name,
              description: r.description,
              stars: r.stargazers_count,
              url: r.html_url,
            })),
          ),
        );
      } catch (err) {
        return formatError(err);
      }
    },
  );

  reg(
    "star_repository",
    {
      description: "Star a GitHub repository.",
      inputSchema: { owner: z.string().optional(), repo: z.string().optional() },
      annotations: getToolAnnotations("star_repository"),
    },
    async (args: any) => {
      try {
        const { owner, repo } = resolveTarget(args.owner, args.repo, sessionId);
        await octokit.activity.starRepoForAuthenticatedUser({ owner, repo });
        return formatOptimizedResponse({ ok: true, starred: `${owner}/${repo}` });
      } catch (err) {
        return formatError(err);
      }
    },
  );

  reg(
    "unstar_repository",
    {
      description: "Remove star from a GitHub repository.",
      inputSchema: { owner: z.string().optional(), repo: z.string().optional() },
      annotations: getToolAnnotations("unstar_repository"),
    },
    async (args: any) => {
      try {
        const { owner, repo } = resolveTarget(args.owner, args.repo, sessionId);
        await octokit.activity.unstarRepoForAuthenticatedUser({ owner, repo });
        return formatOptimizedResponse({ ok: true, unstarred: `${owner}/${repo}` });
      } catch (err) {
        return formatError(err);
      }
    },
  );

  reg(
    "search_orgs",
    {
      description: "Search GitHub organizations.",
      inputSchema: {
        q: z.string(),
        per_page: z.number().min(1).max(30).optional().default(15),
      },
      annotations: getToolAnnotations("search_orgs"),
    },
    async (args: any) => {
      try {
        const res = await octokit.search.users({
          q: `${args.q} type:org`,
          per_page: args.per_page || 15,
        });
        return formatOptimizedResponse(
          clean(
            res.data.items.map((o) => ({
              login: o.login,
              url: o.html_url,
              avatar_url: o.avatar_url,
            })),
          ),
        );
      } catch (err) {
        return formatError(err);
      }
    },
  );

  reg(
    "delete_github_repository",
    {
      description:
        "DESTRUCTIVE: Permanently delete a GitHub repository. Always confirm explicitly with the user first.",
      inputSchema: {
        owner: z.string(),
        repo: z.string(),
        confirm_full_name: z
          .string()
          .describe("Must exactly match 'owner/repo' to proceed."),
      },
      annotations: getToolAnnotations("delete_github_repository"),
    },
    async (args: any) => {
      try {
        assertValidOwnerRepo(args.owner, args.repo);
        const expected = `${args.owner}/${args.repo}`;
        if (args.confirm_full_name !== expected) {
          throw new Error(
            `Confirmation mismatch: confirm_full_name must exactly match "${expected}".`,
          );
        }
        await octokit.repos.delete({ owner: args.owner, repo: args.repo });
        return formatOptimizedResponse({ ok: true, deleted: expected });
      } catch (err) {
        return formatError(err);
      }
    },
  );

  // =========================================================================
  // 7. Advanced Issue & PR Operations
  // =========================================================================

  reg(
    "request_pull_request_reviewers",
    {
      description: "Request individual or team reviewers on a pull request.",
      inputSchema: {
        owner: z.string().optional(),
        repo: z.string().optional(),
        pull_number: z.number(),
        reviewers: z.array(z.string()).optional(),
        team_reviewers: z.array(z.string()).optional(),
      },
      annotations: getToolAnnotations("request_pull_request_reviewers"),
    },
    async (args: any) => {
      try {
        const { owner, repo } = resolveTarget(args.owner, args.repo, sessionId);
        await octokit.pulls.requestReviewers({
          owner,
          repo,
          pull_number: args.pull_number,
          reviewers: args.reviewers,
          team_reviewers: args.team_reviewers,
        });
        return formatOptimizedResponse({
          ok: true,
          pull_number: args.pull_number,
          reviewers: args.reviewers || [],
        });
      } catch (err) {
        return formatError(err);
      }
    },
  );

  reg(
    "enable_pull_request_auto_merge",
    {
      description: "Enable auto-merge on a pull request via GraphQL.",
      inputSchema: {
        owner: z.string().optional(),
        repo: z.string().optional(),
        pull_number: z.number(),
        merge_method: z.enum(["MERGE", "SQUASH", "REBASE"]).optional(),
      },
      annotations: getToolAnnotations("enable_pull_request_auto_merge"),
    },
    async (args: any) => {
      try {
        const { owner, repo } = resolveTarget(args.owner, args.repo, sessionId);
        const pr = await octokit.pulls.get({
          owner,
          repo,
          pull_number: args.pull_number,
        });
        const mutation = `mutation($prId: ID!, $method: PullRequestMergeMethod!) {
          enablePullRequestAutoMerge(input: { pullRequestId: $prId, mergeMethod: $method }) {
            pullRequest { number autoMergeRequest { enabledAt mergeMethod } }
          }
        }`;
        const res: any = await octokit.request("POST /graphql", {
          query: mutation,
          variables: {
            prId: pr.data.node_id,
            method: args.merge_method || (options.getPreferences?.().preferSquashMerge === false ? "MERGE" : "SQUASH"),
          },
        });
        return formatOptimizedResponse(
          res.data?.data?.enablePullRequestAutoMerge?.pullRequest || { ok: true },
        );
      } catch (err) {
        return formatError(err);
      }
    },
  );

  reg(
    "resolve_review_thread",
    {
      description: "Resolve or unresolve a pull request review thread by GraphQL thread ID.",
      inputSchema: {
        thread_id: z.string(),
        resolve: z.boolean().optional().default(true),
      },
      annotations: getToolAnnotations("resolve_review_thread"),
    },
    async (args: any) => {
      try {
        const op = args.resolve === false ? "unresolveReviewThread" : "resolveReviewThread";
        const mutation = `mutation($id: ID!) {
          ${op}(input: { threadId: $id }) { thread { id isResolved } }
        }`;
        const res: any = await octokit.request("POST /graphql", {
          query: mutation,
          variables: { id: args.thread_id },
        });
        return formatOptimizedResponse(res.data?.data?.[op]?.thread || { ok: true });
      } catch (err) {
        return formatError(err);
      }
    },
  );

  reg(
    "update_issue_comment",
    {
      description: "Update the body of an existing issue or PR comment.",
      inputSchema: {
        owner: z.string().optional(),
        repo: z.string().optional(),
        comment_id: z.number(),
        body: z.string(),
      },
      annotations: getToolAnnotations("update_issue_comment"),
    },
    async (args: any) => {
      try {
        const { owner, repo } = resolveTarget(args.owner, args.repo, sessionId);
        const res = await octokit.issues.updateComment({
          owner,
          repo,
          comment_id: args.comment_id,
          body: args.body,
        });
        return formatOptimizedResponse({ id: res.data.id, url: res.data.html_url });
      } catch (err) {
        return formatError(err);
      }
    },
  );

  reg(
    "add_issue_reaction",
    {
      description: "Add an emoji reaction to an issue or issue comment.",
      inputSchema: {
        owner: z.string().optional(),
        repo: z.string().optional(),
        issue_number: z.number().optional(),
        comment_id: z.number().optional(),
        content: z.enum([
          "+1", "-1", "laugh", "confused", "heart", "hooray", "rocket", "eyes",
        ]),
      },
      annotations: getToolAnnotations("add_issue_reaction"),
    },
    async (args: any) => {
      try {
        const { owner, repo } = resolveTarget(args.owner, args.repo, sessionId);
        if (args.comment_id) {
          await octokit.reactions.createForIssueComment({
            owner,
            repo,
            comment_id: args.comment_id,
            content: args.content,
          });
        } else if (args.issue_number) {
          await octokit.reactions.createForIssue({
            owner,
            repo,
            issue_number: args.issue_number,
            content: args.content,
          });
        } else {
          throw new Error("Provide either issue_number or comment_id.");
        }
        return formatOptimizedResponse({ ok: true, reaction: args.content });
      } catch (err) {
        return formatError(err);
      }
    },
  );

  reg(
    "hide_issue_comment",
    {
      description: "Minimize/hide an issue or PR comment by GraphQL node ID.",
      inputSchema: {
        comment_node_id: z.string(),
        classifier: z
          .enum(["ABUSE", "OFF_TOPIC", "OUTDATED", "RESOLVED", "DUPLICATE", "SPAM"])
          .optional()
          .default("OUTDATED"),
      },
      annotations: getToolAnnotations("hide_issue_comment"),
    },
    async (args: any) => {
      try {
        const mutation = `mutation($id: ID!, $classifier: ReportedContentClassifiers!) {
          minimizeComment(input: { subjectId: $id, classifier: $classifier }) {
            minimizedComment { isMinimized minimizedReason }
          }
        }`;
        const res: any = await octokit.request("POST /graphql", {
          query: mutation,
          variables: {
            id: args.comment_node_id,
            classifier: args.classifier || "OUTDATED",
          },
        });
        return formatOptimizedResponse(
          res.data?.data?.minimizeComment?.minimizedComment || { ok: true },
        );
      } catch (err) {
        return formatError(err);
      }
    },
  );

  // Helper export check so lockdown helper is exercised cleanly
  void filterItemsForLockdown;
}
