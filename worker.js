
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
  "Access-Control-Max-Age": "86400"
};

const ACTIVE_KEY = "__aurex_active_script__";

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...CORS,
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store"
    }
  });
}

function plain(data, status = 200) {
  return new Response(data, {
    status,
    headers: {
      ...CORS,
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store"
    }
  });
}

function isAdmin(request, env) {
  const auth = request.headers.get("Authorization") || "";
  return !!env.ADMIN_TOKEN &&
    auth === `Bearer ${env.ADMIN_TOKEN}`;
}

function createId() {
  return crypto.randomUUID().replaceAll("-", "").slice(0, 12);
}

async function getRecord(env, id) {
  const value = await env.SCRIPTS.get(id);
  if (!value) return null;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: CORS
      });
    }

    if (!env.SCRIPTS) {
      return json({ error: "SCRIPTS KV binding missing" }, 500);
    }

    // GET ACTIVE SCRIPT INFORMATION
    if (path === "/api/active" && request.method === "GET") {
      const activeId = await env.SCRIPTS.get(ACTIVE_KEY);

      if (!activeId) {
        return json({ error: "No active script" }, 404);
      }

      const record = await getRecord(env, activeId);

      if (!record) {
        return json({ error: "Active script not found" }, 404);
      }

      return json({
        id: record.id,
        name: record.name,
        createdAt: record.createdAt,
        updatedAt: record.updatedAt,
        url: url.origin + "/api/scripts/" + record.id
      });
    }

    // CREATE SCRIPT
    if (path === "/api/scripts" && request.method === "POST") {
      if (!isAdmin(request, env)) {
        return json({ error: "Unauthorized" }, 401);
      }

      let body;
      try {
        body = await request.json();
      } catch {
        return json({ error: "Invalid JSON" }, 400);
      }

      if (!body || typeof body.code !== "string" ||
          !body.code.trim()) {
        return json({ error: "Lua code is required" }, 400);
      }

      if (body.code.length > 500000) {
        return json({ error: "Script too large" }, 413);
      }

      const id = createId();
      const now = new Date().toISOString();

      const record = {
        id,
        name: String(body.name || "AUREX Script").slice(0, 100),
        code: body.code,
        createdAt: now,
        updatedAt: now
      };

      await env.SCRIPTS.put(id, JSON.stringify(record));

      // Remember the main script
      await env.SCRIPTS.put(ACTIVE_KEY, id);

      return json({
        success: true,
        id,
        name: record.name,
        url: url.origin + "/api/scripts/" + id
      }, 201);
    }

    const match = path.match(/^\/api\/scripts\/([a-zA-Z0-9_-]+)$/);

    if (!match) {
      return json({ error: "Endpoint not found" }, 404);
    }

    const id = match[1];
    const record = await getRecord(env, id);

    if (!record) {
      return json({ error: "Script not found" }, 404);
    }

    // PUBLIC LUA TEXT
    if (request.method === "GET") {
      return plain(record.code);
    }

    // UPDATE LUA
    if (request.method === "PUT") {
      if (!isAdmin(request, env)) {
        return json({ error: "Unauthorized" }, 401);
      }

      let body;
      try {
        body = await request.json();
      } catch {
        return json({ error: "Invalid JSON" }, 400);
      }

      if (!body || typeof body.code !== "string" ||
          !body.code.trim()) {
        return json({ error: "Lua code is required" }, 400);
      }

      if (body.code.length > 500000) {
        return json({ error: "Script too large" }, 413);
      }

      record.code = body.code;
      record.name = String(body.name || record.name).slice(0, 100);
      record.updatedAt = new Date().toISOString();

      await env.SCRIPTS.put(id, JSON.stringify(record));
      await env.SCRIPTS.put(ACTIVE_KEY, id);

      return json({
        success: true,
        id,
        name: record.name,
        updatedAt: record.updatedAt,
        url: url.origin + "/api/scripts/" + id
      });
    }

    return json({ error: "Method not allowed" }, 405);
  }
};
