---
type: Note
title: "Sandbox para MCPs y herramientas: decisión y blueprint (dic-2026)"
description: "# Sandbox para MCPs y herramientas: decisión y blueprint
  (dic-2026) Espacio medido = tres planos que se exigen juntos: 1. Ejecución:
  microVM (Firecracker/gVi..."
tags:
  - sandbox
  - mcp
  - agentes
  - decision
  - blueprint
generated:
  by: agent:context-router
  at: 2026-12-22T03:36:16.783Z
---

# Sandbox para MCPs y herramientas: decisión y blueprint (dic-2026)

Espacio medido = tres planos que se exigen juntos:
1. Ejecución: microVM (Firecracker/gVisor/Kata) —o como mínimo contenedor con límites—, un sandbox por sesión/tarea/usuario, TTL, workspace propio y egress deny-by-default con allowlist de hosts.
2. Herramientas: gateway MCP fuera del sandbox con allowlist estática de servidores y tools (nada de descubrimiento dinámico para terceros), secretos/OAuth en el host inyectados por proxy solo hacia destinos aprobados, timeouts y tope de tamaño de salida.
3. Medición: presupuesto por sesión (CPU-s, GiB-s, disco, egress, llamadas a tools, tokens y USD) con corte duro y auditoría. En Cloudflare el lugar natural para ese contador es un Durable Object.

Reglas: el sandbox es la unidad mínima de confianza (todo proceso adentro ve los mismos archivos y credenciales); los secretos van fuera; un contenedor plano no es frontera contra código hostil; toda salida de tool es input no confiable; MCP es protocolo, no boundary.

Decisión rápida:
- Local, cero infra: Docker Sandboxes (sbx run copilot o tu agente) con --static-mcp, preset Locked Down y secretos en el host; complemento copilot /sandbox.
- Nube gestionada: Vercel Sandbox (Firecracker + firewall con credential brokering), Fly.io Sprites (persistentes, egress en host, conectores, spend caps; ideal para hostear MCP servers), E2B (simple, core OSS), Upstash Box (contenedor barato con agente incluido).
- Cloudflare: Workers + Durable Objects (estado/medición) + Sandbox SDK Containers (Linux microVM) + Dynamic Workers/Code Mode para composición de tools; requiere plan Paid.
- Self-hosted: microsandbox (microVM local/cloud/BYOC) u OpenSandbox (K8s, Firecracker, credential vault). workerd (ex celld) solo para código propio confiable.
- context-router: hoy es MCP stdio en Node 22 (perfiles private 6 tools / public 4 tools, presupuesto budget_tokens). No entra en un Worker isolate (necesita Node, Turso nativo, ONNX y disco). Para gateway: exponerlo por Streamable HTTP con OAuth/bearer y scopes private/public, correrlo en su propio contenedor/sandbox, registrarlo estático en el gateway; para código no confiable, que el sandbox del agente no lea el índice privado ni context_remember.
