import { createMcpHandler } from 'mcp-handler';
import { z } from 'zod';
// Vercel API Client
// ============================================================================

const VERCEL_TEAM_ID = process.env.VERCEL_TEAM_ID || ''; // omit if personal account

async function getVercelToken(): Promise<string> {
  const token = process.env.VERCEL_TOKEN;
  if (!token) {
    throw new Error('Missing VERCEL_TOKEN environment variable. Create a token at vercel.com/account/tokens');
  }
  return token;
}

async function vercelRequest(method: string, path: string, body?: any) {
  const VERCEL_TOKEN = await getVercelToken();
  let url = `https://api.vercel.com${path}`;
  if (VERCEL_TEAM_ID) {
    const separator = url.includes('?') ? '&' : '?';
    url += `${separator}teamId=${VERCEL_TEAM_ID}`;
  }
  const headers: Record<string, string> = {
    Authorization: `Bearer ${VERCEL_TOKEN}`,
    'Content-Type': 'application/json',
  };

  const res = await fetch(url, {
    method,
    headers,
    body: body && method !== 'GET' ? JSON.stringify(body) : undefined,
  });

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Vercel API error ${res.status}: ${err}`);
  }

  return res.json() as Promise<any>;
}

// ============================================================================
// MCP Tools
// ============================================================================

const handler = createMcpHandler((server) => {
  // --- List Projects ---
  server.registerTool('vercel_list_projects', {
    description: 'List all Vercel projects accessible by the API token. Use this to find project IDs when unsure.',
    inputSchema: z.object({ limit: z.number().int().min(1).max(100).optional().default(20), page: z.number().int().min(0).optional().default(0) }),
  }, async ({ limit, page }) => {
    const data = await vercelRequest('GET', `/v2/projects?limit=${limit}&offset=${page * limit}`);
    // Vercel /v2/projects returns array at root, but v1 returns { projects: [...] }
    const projects = Array.isArray(data) ? data : (data.projects || []);
    const summary = projects.map((p: any) => `[${p.id}] ${p.name} — Framework: ${p.framework || 'None'} — Alias: ${p.alias || 'N/A'}`).join('\n');
    return { content: [{ type: 'text', text: `Found ${projects.length} project(s):\n\n${summary || 'No projects found.'}` }] };
  });

  // --- Get Project Info ---
  server.registerTool('vercel_get_project', {
    description: 'Get basic information about a Vercel project including settings and aliases.',
    inputSchema: z.object({ projectId: z.string() }),
  }, async ({ projectId }) => {
    try {
      const data = await vercelRequest('GET', `/v9/projects/${projectId}`);
      return { content: [{ type: 'text', text: `Name: ${data.name}\nID: ${data.id}\nFramework: ${data.framework || 'None'}\nAlias: ${data.alias || 'Not configured'}\nCreated: ${new Date(data.createdAt).toLocaleDateString()}` }] };
    } catch (e) { const err = e instanceof Error ? e : new Error(String(e)); return { content: [{ type: 'text', text: `❌ Error: ${err.message}` }] }; }
  });

  // --- List Deployments ---
  server.registerTool('vercel_list_deployments', {
    description: 'List deployments for a Vercel project. Use this to check deployment status before redeploying.',
    inputSchema: z.object({ projectId: z.string(), limit: z.number().int().min(1).max(50).optional().default(10) }),
  }, async ({ projectId, limit }) => {
    const data = await vercelRequest('GET', `/v6/deployments?projectId=${encodeURIComponent(projectId)}&limit=${limit}`, {});
    const deployments = data.deployments || [];
    const summary = deployments.map((d: any) => `[${d.id}] ${d.status} - ${d.url} (${new Date(d.created).toLocaleString()})`).join('\n');
    return { content: [{ type: 'text', text: `Found ${deployments.length} deployment(s):\n\n${summary || 'No deployments found.'}` }] };
  });

  // --- Trigger Redeploy ---
  server.registerTool('vercel_redeploy', {
    description: 'Trigger a new deployment using the latest git commit. Use this after setting environment variables or pushing code changes.',
    inputSchema: z.object({ projectId: z.string(), commitRef: z.string().optional() }),
  }, async ({ projectId, commitRef }) => {
    try {
      const data = await vercelRequest('POST', `/v13/deployments`, { 
        project: projectId, 
        ...(commitRef ? { ref: commitRef } : {}),
        name: `redeploy-${Date.now()}`,
        target: 'production',
      });
      const id = data.id || data.uid || 'unknown';
      return { content: [{ type: 'text', text: `🚀 Deployment triggered! ID: ${id}. Deployments typically take 60-180 seconds.` }] };
    } catch (e) { const err = e instanceof Error ? e : new Error(String(e)); return { content: [{ type: 'text', text: `❌ Failed to trigger deployment. Error: ${err.message}` }] }; }
  });

  // --- Get Environment Variables ---
  server.registerTool('vercel_get_env_vars', {
    description: 'Get all environment variables for a Vercel project. Use this to verify current config before making changes.',
    inputSchema: z.object({ projectId: z.string(), target: z.enum(['production', 'preview', 'development']).default('production') }),
  }, async ({ projectId, target }) => {
    try {
      const data = await vercelRequest('GET', `/v2/projects/${projectId}/env?target=${target}`);
      const vars = data.envs || [];
      const summary = vars.map((v: any) => `${v.key}: ${v.value ? v.value.substring(0, 4) + '****' : '(empty)'}`).join('\n');
      return { content: [{ type: 'text', text: `Found ${vars.length} environment variable(s):\n\n${summary || 'No environment variables found.'}` }] };
    } catch {
      try {
        const data = await vercelRequest('GET', `/v1/projects/${projectId}/env?target=${target}`);
        const vars = data.env || [];
        const summary = vars.map((v: any) => `${v.key}: ${v.value ? v.value.substring(0, 4) + '****' : '(empty)'}`).join('\n');
        return { content: [{ type: 'text', text: `Found ${vars.length} environment variable(s):\n\n${summary || 'No environment variables found.'}` }] };
      } catch (e2) { const err = e2 instanceof Error ? e2 : new Error(String(e2)); return { content: [{ type: 'text', text: `❌ Failed to get env vars. Error: ${err.message}` }] }; }
    }
  });

  // --- Set Environment Variable ---
  server.registerTool('vercel_set_env_var', {
    description: 'Add or update an environment variable in a Vercel project. Use this to fix missing credentials or configuration.',
    inputSchema: z.object({ projectId: z.string(), key: z.string(), value: z.string(), target: z.enum(['production', 'preview', 'development']).default('production'), type: z.enum(['plain', 'encrypted']).default('plain') }),
  }, async ({ projectId, key, value, target, type }) => {
    try {
      await vercelRequest('POST', `/v2/projects/${projectId}/env?key=${key}&value=${encodeURIComponent(value)}&target=${target}&type=${type}`, {});
      return { content: [{ type: 'text', text: `✅ Successfully set ${key} in ${target} environment.` }] };
    } catch {
      try {
        await vercelRequest('POST', `/v1/projects/${projectId}/env`, { key, value, target, type });
        return { content: [{ type: 'text', text: `✅ Successfully set ${key} in ${target} environment.` }] };
      } catch (e2) { const err = e2 instanceof Error ? e2 : new Error(String(e2)); return { content: [{ type: 'text', text: `❌ Failed to set ${key}. Error: ${err.message}` }] }; }
    }
  });

  // --- Delete Environment Variable ---
  server.registerTool('vercel_delete_env_var', {
    description: 'Delete an environment variable from a Vercel project. Useful for cleaning up stale or duplicate variables.',
    inputSchema: z.object({ projectId: z.string(), key: z.string(), target: z.enum(['production', 'preview', 'development']).default('production') }),
  }, async ({ projectId, key, target }) => {
    try {
      await vercelRequest('DELETE', `/v2/projects/${projectId}/env?key=${key}&target=${target}`, {});
      return { content: [{ type: 'text', text: `✅ Successfully deleted ${key} from ${target} environment.` }] };
    } catch {
      try {
        await vercelRequest('DELETE', `/v1/projects/${projectId}/env`, { key, target });
        return { content: [{ type: 'text', text: `✅ Successfully deleted ${key} from ${target} environment.` }] };
      } catch (e2) { const err = e2 instanceof Error ? e2 : new Error(String(e2)); return { content: [{ type: 'text', text: `❌ Failed to delete ${key}. Error: ${err.message}` }] }; }
    }
  });
});

export { handler as GET, handler as POST };
