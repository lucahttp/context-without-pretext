---
type: Note
title: Copilot CLI contenedor oficial ghcr.io/github/copilot-cli (corrección dic-2026)
description: "# Copilot CLI contenedor oficial ghcr.io/github/copilot-cli
  (corrección dic-2026) Corrección: sí existe una imagen oficial de contenedor
  de GitHub Copilot CL..."
tags:
  - copilot-cli
  - copilot-sdk
  - docker
  - container
  - mcp
  - sandbox
generated:
  by: agent:context-router
  at: 2026-12-22T10:37:03.054Z
---

# Copilot CLI contenedor oficial ghcr.io/github/copilot-cli (corrección dic-2026)

Corrección: sí existe una imagen oficial de contenedor de GitHub Copilot CLI: github.com/github/copilot-cli/tree/main/container, publicada como ghcr.io/github/copilot-cli (linux/amd64 y arm64; tags por versión, latest, prerelease; tags mutables, pinchar por digest; attestation con gh attestation verify). La página docs.github.com de "backend services" está desactualizada cuando dice que no hay imagen oficial.

Qué es: Copilot CLI corriendo como servidor headless para clientes del Copilot SDK (@microsoft/copilot-sdk en Node, también Python/Go/.NET/Rust), no para terminal interactiva. Imagen Debian trixie-slim + ca-certificates + openssl + solo el binario copilot (verificado contra SHA256SUMS.txt). Usuario no-root copilot uid 10001; HOME=/home/copilot; WORKDIR /home/copilot/workspace; EXPOSE 4321; COPILOT_PORT=4321; COPILOT_AUTO_UPDATE=false. Entrypoint: copilot --headless --no-auto-update --host 0.0.0.0 --port "$COPILOT_PORT" "$@".

Uso: export COPILOT_CONNECTION_TOKEN="$(openssl rand -hex 32)"; docker run --rm -p 127.0.0.1:4321:4321 -e COPILOT_CONNECTION_TOKEN -v "$PWD:/home/copilot/workspace" -v copilot-state:/home/copilot/.copilot ghcr.io/github/copilot-cli:latest. Cliente: new CopilotClient({ mode: "empty", runtime: RuntimeConnection.forTcp("127.0.0.1", 4321, { connectionToken }) }). El entrypoint exige COPILOT_CONNECTION_TOKEN y rechaza tokens con forma de GitHub; COPILOT_CONNECTION_TOKEN_GENERATE=true genera e imprime uno en logs (solo local). Transporte JSON-RPC 2.0 sobre TCP plano sin TLS: loopback o red aislada. Identidad GitHub por sesión (github: { token: user.githubToken }) o server-wide con COPILOT_GITHUB_TOKEN (precedencia sobre GH_TOKEN/GITHUB_TOKEN); en multi-usuario dejar las server-wide sin setear.

Control por sesión desde el backend SDK: mcpServers (http/sse remotos o local/stdio con command, args, env, cwd, timeout; cada uno con tools: ["*"] | lista | []), disabledMcpServers, availableTools/excludedTools con patrones builtin:*, mcp:*, mcp:<server>-<tool>, custom:* (excludedTools pisa a availableTools), mode:"empty" obligatorio en servidor compartido (copilot-cli expone herramientas del SO ambiente), sessionIdleTimeoutSeconds o --session-idle-timeout, sessionFs para filesystem por sesión, y sandboxConfig opcional (enabled, sandboxMcpServers, userPolicy.network.allowOutbound) aplicado antes de lanzar MCPs si el runtime y el SO lo soportan. Tools custom (defineTool) corren en el proceso del backend; MCPs locales/stdio y builtin corren dentro del contenedor como uid 10001. El connectionToken solo autoriza la conexión al runtime, no la propiedad de sesiones: el backend autentica al usuario, guarda dueño de sessionId y valida antes de resume/delete.

Límites: la imagen no trae cuotas de CPU/RAM/disco ni política de red (usar docker --cpus --memory --pids-limit --read-only/mounts RO, o K8s resources/ResourceQuota/NetworkPolicy/ClusterIP; o correrla dentro de microVM E2B/Vercel/Sprites/Cloudflare/sbx). No trae node/npx/python/git/curl: para MCPs stdio hay que derivar imagen propia (FROM ghcr.io/github/copilot-cli@sha256:... con runtimes y MCPs pinneados) o usar MCP HTTP. Varias sesiones comparten uid 10001 y filesystem: separación lógica, no de kernel; para tenants mutuamente no confiables con shell/filesystem, un contenedor por tenant con workspace, COPILOT_HOME, credenciales y connectionToken propios. Sin idle timeout por defecto; un solo proceso es punto único de fallo.

Encaje: la imagen oficial es Copilot como motor para tu propia app (servidor SDK); sbx run copilot es Copilot CLI interactivo en microVM con gateway MCP y secretos en host. Se combinan: imagen oficial dentro de un runtime que ponga límites, red, aislamiento y medición.
