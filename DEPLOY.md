# Deploying to a VPS

Everything runs as three containers: PostgreSQL, the API, and an edge (Caddy) that
terminates TLS, serves the frontend and proxies `/api`. Only the edge is exposed.

```
internet ──▶ edge :80/:443  ──┬──▶ /api/*  ──▶ backend :3001 ──▶ db :5432
             (TLS, static)    └──▶ /*       ──▶ built SPA
```

## Sizing

Roughly 1.2 GB at idle. **4 GB is comfortable**; 2 GB works with the lower memory
limits noted below. Avoid 1 GB — PostgreSQL, Node and a Docker build together will OOM.

Every managed user database lives on this one PostgreSQL instance and holds a pool, so
keep `TENANT_POOL_CONNECTION_BUDGET` below `POSTGRES_MAX_CONNECTIONS`.

## 1. Prepare the server

```bash
ssh root@YOUR_VPS_IP
apt update && apt install -y docker.io docker-compose-plugin git
```

Point your domain's **A record** at the VPS IP before continuing — Caddy cannot obtain a
certificate until DNS resolves, and repeated failures hit Let's Encrypt's rate limits.

Open only what is needed:

```bash
ufw allow OpenSSH && ufw allow 80 && ufw allow 443 && ufw enable
```

Do **not** open 5432 or 3001. The overlay does not publish them; they are reachable only
inside the Docker network.

## 2. Configure

Two ways to get the code onto the server. **Pre-built images need no clone** and no
build on the VPS — a small server with 1–2 GB will struggle to build the frontend, so
this is usually the better option.

### Option A — pre-built images (no clone, no build)

Push to `main` and the `publish images` workflow builds both images and pushes them to
GitHub Container Registry. On the VPS you need only two files:

```bash
mkdir -p /root/kernabase && cd /root/kernabase
curl -O https://raw.githubusercontent.com/YOUR_USER/YOUR_REPO/main/docker-compose.registry.yml
nano .env      # see below, plus IMAGE_PREFIX and IMAGE_TAG
docker compose -f docker-compose.registry.yml up -d
```

Add to `.env`:

```bash
IMAGE_PREFIX=ghcr.io/YOUR_USER/YOUR_REPO   # the workflow appends -backend / -edge
IMAGE_TAG=latest                           # or a version tag / commit sha to pin
```

If the package is private, authenticate first:
`echo $GITHUB_TOKEN | docker login ghcr.io -u YOUR_USER --password-stdin`

Update with `docker compose -f docker-compose.registry.yml pull && ... up -d`. Rolling
back is a matter of changing `IMAGE_TAG` to an earlier sha and running that again.

### Option B — build on the server

```bash
git clone YOUR_REPO_URL kernabase && cd kernabase
cp .env.example .env
```

Fill in `.env`:

```bash
POSTGRES_PASSWORD=$(openssl rand -hex 24)
STUDIO_JWT_SECRET=$(openssl rand -base64 48)
STUDIO_SECRET=$(openssl rand -base64 48)
SITE_ADDRESS=studio.example.com          # bare domain, no scheme
PUBLIC_ORIGIN=https://studio.example.com # with scheme; becomes CORS_ORIGINS
```

On a 2 GB VPS also set:

```bash
DB_MEMORY_LIMIT=768m
BACKEND_MEMORY_LIMIT=384m
EDGE_MEMORY_LIMIT=96m
POSTGRES_SHARED_BUFFERS=128MB
TENANT_POOL_CONNECTION_BUDGET=40
```

> **`STUDIO_SECRET` cannot be rotated casually.** It derives the key that encrypts every
> stored database password. Changing it makes all of them undecryptable, and there is no
> re-encryption command yet. Generate it once and back it up somewhere you will not lose.

Leave `ALLOW_PRIVATE_DATABASE_HOSTS=false`. On a shared server it is what stops one user
pointing the studio at the control plane or scanning the internal network.

### Closing signup

Anyone who can open the site can create an account and provision databases. Once your own
account exists, set this in `.env` and run `docker compose up -d` with the same `-f` files
you deploy with. Existing accounts keep working.

```
ALLOW_SIGNUP=false
```

## 2b. If the server already runs a web server

Check before starting — a second process cannot bind ports 80 and 443:

```bash
ss -lptn 'sport = :80 or sport = :443'
```

If Caddy, nginx or Apache already serves other sites there, keep it as the TLS
terminator and run this stack on a loopback port behind it:

```bash
echo "EDGE_LOCAL_PORT=8081" >> .env
docker compose -f docker-compose.registry.yml -f docker-compose.behind-proxy.yml up -d
```

Then add one site block to the existing proxy. For Caddy (`/etc/caddy/Caddyfile`):

```
studio.example.com {
	reverse_proxy 127.0.0.1:8081
}
```

`systemctl reload caddy`, and it obtains the certificate itself. For nginx, proxy to the
same address and keep `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;` so
rate limiting still sees real client addresses.

The overlay sets `TRUSTED_PROXY_HOPS=2` — the host proxy plus this stack's own edge.
Undercount it and every visitor shares one rate-limit bucket.

## 3. Start

Option A (images):

```bash
docker compose -f docker-compose.registry.yml up -d
docker compose -f docker-compose.registry.yml ps
```

Option B (build on the server):

```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build
docker compose -f docker-compose.yml -f docker-compose.prod.yml ps
```

All three should report `healthy`. First start takes a few minutes: it builds the
frontend and the API, then obtains a certificate.

```bash
curl https://studio.example.com/api/health/ready
```

If TLS fails, `docker compose logs edge` names the reason — almost always DNS not yet
pointing here, or 80/443 blocked.

## 4. Reduce the control-plane privileges

The stack starts as the `postgres` superuser, which is more than the API needs. The
`_studio` schema holds every user's password hash, encrypted database password and MCP
token hash, so give the API its own role:

```sql
CREATE ROLE studio_app LOGIN PASSWORD 'a-new-strong-password' CREATEDB CREATEROLE;
REVOKE ALL ON DATABASE mydb FROM PUBLIC;
REVOKE CONNECT ON DATABASE postgres, template1 FROM PUBLIC;
GRANT CONNECT ON DATABASE mydb TO studio_app;
GRANT ALL ON SCHEMA _studio TO studio_app;
GRANT ALL ON ALL TABLES IN SCHEMA _studio TO studio_app;
GRANT pg_signal_backend TO studio_app;
```

`CREATEDB` and `CREATEROLE` are required for managed project provisioning, and
`pg_signal_backend` lets the API stop overrunning queries. Then set
`POSTGRES_USER`/`POSTGRES_PASSWORD` to that role and restart.

## 5. Back up

Losing the database volume loses every user's data. Daily dump, kept off-box:

```bash
cat >/etc/cron.daily/kernabase-backup <<'SH'
#!/bin/sh
cd /root/kernabase || exit 1
docker compose -f docker-compose.yml -f docker-compose.prod.yml exec -T db \
  pg_dumpall -U "${POSTGRES_USER:-postgres}" | gzip > "/root/backups/$(date +%F).sql.gz"
find /root/backups -name '*.sql.gz' -mtime +14 -delete
SH
chmod +x /etc/cron.daily/kernabase-backup && mkdir -p /root/backups
```

`pg_dumpall` is used rather than `pg_dump` so tenant roles are captured too — a dump
without them restores databases whose owners do not exist. Copy the files off the VPS;
a backup on the same disk is not a backup. Test a restore before you rely on it.

## 6. Updating

Option A (images):

```bash
docker compose -f docker-compose.registry.yml pull
docker compose -f docker-compose.registry.yml up -d
```

Option B (build on the server):

```bash
git pull
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build
```

Migrations run on boot under a PostgreSQL advisory lock, so this is safe to repeat.

## Operating notes

```bash
# logs
docker compose -f docker-compose.yml -f docker-compose.prod.yml logs -f backend

# psql, over an SSH tunnel — the port is not published publicly
ssh -L 55432:localhost:55432 root@YOUR_VPS_IP
docker compose -f docker-compose.yml -f docker-compose.prod.yml exec db psql -U postgres -d mydb
```

## Known limitations

- **No TLS to tenant databases.** The backend connects to user-supplied databases without
  SSL, so hosted providers that require it (Supabase, Neon, RDS with `rds.force_ssl`)
  cannot be added. Managed projects are unaffected — they are local to this server.
- **A forgotten password cannot be reset by email.** Users can change a password they know
  under Account. Changing it, or using "Log out everywhere", ends existing sessions at once.
- **Rate limits are per instance.** One replica is assumed. Behind a load balancer,
  enforce limits at the ingress as well.
- **Single host.** No replication or failover; the backup above is the recovery plan.
