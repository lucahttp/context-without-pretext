---
type: Note
title: Panorama de sandboxes para agentes y MCPs (dic-2026)
description: "# Panorama de sandboxes para agentes y MCPs (dic-2026) Docker
  Sandboxes (sbx): microVM local o cloud con kernel propio y Docker privado;
  gateway MCP integrad..."
tags:
  - sandbox
  - microvm
  - comparativa
  - mcp
  - precios
generated:
  by: agent:context-router
  at: 2026-12-22T03:36:21.097Z
---

# Panorama de sandboxes para agentes y MCPs (dic-2026)

Docker Sandboxes (sbx): microVM local o cloud con kernel propio y Docker privado; gateway MCP integrado (remotos, secretos/OAuth en host, modo estático, code-mode, Cedar con AI Governance); local sin medir, cloud por tamaño/runtime; MCP stdio locales corren en el host (caveat); usar --clone en vez de workspace RW directo.

Fly.io Sprites: microVM hardware-isolated persistente con disco, checkpoint/fork en ~1 s, sleep sin costo; CPU US$0,0385/CPU-h, RAM US$0,021875/GB-h, hot storage US$0,000683/GB-h, cold US$0,000027/GB-h; egress policy aplicada en el host (host/path/método), conectores que evitan credenciales dentro del Sprite, tokens acotados y spend cap por Sprite. La doc lo recomienda para MCP servers (uno por Sprite). Sprites 2 solo iad, sin SOC 2/UE aún.

Vercel Sandbox: Firecracker microVM; Active CPU US$0,128/h + memoria aprovisionada US$0,0212/GB-h + creaciones US$0,60/M + egress US$0,15/GB (iad1); Hobby 5 h CPU/mes, 420 GB-h, 45 min de sesión, 10 concurrentes, 4 vCPU/8 GB; Pro US$20/mes, 24 h, 10.000 concurrentes, 8 vCPU/16 GB; 64 GB NVMe. Firewall de egress por dominio/CIDR con credential brokering (inyecta headers solo a requests que matchean host/path/método); policies actualizables en caliente; deny-all. Egress abierto por defecto hasta poner firewall.

E2B: Firecracker microVM, core Apache-2.0 self-hosteable; US$0,000014/vCPU-s + US$0,0000045/GiB-s, disco incluido; Hobby US$0 con US$100 de crédito, 10 concurrentes, 1 h, 8 vCPU/8 GiB; Pro US$150/mes, 100 concurrentes, 24 h. SDK simple; egress abierto por defecto.

Modal Sandboxes: gVisor o microVM; CPU US$0,00003942/core físico-s + RAM US$0,00000667/GiB-s (mín. 0,125 core/128 MiB; default ~US$0,0207/h); se cobra max(pedido, usado); sandboxes 3x tarifa de Functions; GPUs; ideal batch/GPU más que MCP de larga vida.

Daytona: microVM sub-90 ms, fork/snapshot, GPU; US$0,0504/vCPU-h + US$0,0162/GiB-h + storage US$0,000108/GiB-h (primeros 5 GiB gratis); US$200 de crédito; código de producción cerrado en jun-2026 según relevamiento (verificar licencia).

Upstash Box: contenedor aislado (no microVM), agentes Claude Code/Codex/OpenCode/Cursor incluidos, Chromium, git→PR, cron, MCP server propio (mcp.upstash.com/mcp); solo CPU activa US$0,10/0,20/0,40 por CPU-h según tamaño, RAM gratis, storage US$0,10/GB-mes, keep-alive US$8–32/mes; Free 10 boxes y 5 CPU-h/mes; allowlist de egress y Attach Headers que inyectan secretos en el host; solo us-east-1.

microsandbox: microVM local (libkrun, sin daemon/root/cuenta, macOS/Linux/Windows), cloud y BYOC; MCP server propio; bloquea privado/host/link-local/metadata por defecto, allowlist o apagado; credenciales destination-bound sustituidas en el host; snapshots. Mejor opción local-first para código no confiable.

OpenSandbox (AAIF/LF, Apache-2.0): Docker local → Kubernetes; Fast Sandbox con Firecracker (~64 ms p50 restore) con pausa preservando memoria y disco; políticas de red por sandbox, Credential Vault, ingress gateway, SDK MCP, ejemplos Claude Code/Codex/Copilot CLI. Para equipos con K8s.

Gateway MCP: Docker Sandboxes MCP gateway (estático/dinámico, secretos en host, Cedar con AI Governance, code-mode); Docker MCP Gateway (MIT standalone, catálogo 300+ en contenedores, perfiles que habilitan/deshabilitan tools, inyección de credenciales, tracing); ToolHive (Apache-2.0, MCP servers en contenedores, vMCP, operador K8s, registro, authz, auditoría/telemetría; Enterprise con presupuestos); IBM ContextForge (RBAC por tool y rate limits por tool); Cloudflare OAuth Provider + createMcpHandler.

Criterios de seguridad: contenedor plano no es frontera contra código hostil (usar microVM/gVisor/Kata); un sandbox por sesión/tarea/usuario; egress deny-all + allowlist; secretos fuera del sandbox; allowlist estática de tools; outputs de tools son input no confiable; medir CPU/RAM/tiempo/egress/llamadas/tokens con corte duro. Fuente: investigación completa en investigacion-sandbox-mcp-2026-12-22.md (scratch de la sesión).
