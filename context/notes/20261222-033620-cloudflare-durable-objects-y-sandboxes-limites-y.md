---
type: Note
title: "Cloudflare Durable Objects y Sandboxes: límites y cuándo usarlos"
description: "# Cloudflare Durable Objects y Sandboxes: límites y cuándo usarlos
  Durable Objects NO es un sandbox de código no confiable: es un actor de un
  solo hilo con i..."
tags:
  - cloudflare
  - durable-objects
  - containers
  - dynamic-workers
  - sandbox
  - mcp
generated:
  by: agent:context-router
  at: 2026-12-22T03:36:20.017Z
---

# Cloudflare Durable Objects y Sandboxes: límites y cuándo usarlos

Durable Objects NO es un sandbox de código no confiable: es un actor de un solo hilo con identidad por nombre y estado SQLite. Límites: 128 MB de memoria por isolate (se factura como 128 MB mientras el DO está activo); CPU 30 s por request/WebSocket/alarma, configurable a 5 min con limits.cpu_ms; wall time RPC/HTTP sin límite mientras el llamador siga conectado; alarmas 15 min; SQLite 10 GB por objeto en Paid (cuenta Free 5 GB total, solo SQLite); soft limit ~1.000 req/s por objeto. Free: 100K req/día, 13.000 GB-s/día, 5M filas leídas/día, 100K escritas/día. Paid: 1M req/mes + US$0,15/M; 400.000 GB-s/mes + US$12,50/M GB-s; storage US$0,20/GB-mes; filas leídas US$0,001/M, escritas US$1/M. En un espacio medido el DO es el cerebro: sesión→sandboxId (getByName), presupuesto acumulado, rate limiting, auditoría y controlador de un Container.

Sandboxes reales de Cloudflare:
- Containers: microVM con kernel y red propios por instancia, imagen Linux propia (cualquier runtime, MCP server, proceso). Tipos: lite 1/16 vCPU/256 MiB/2 GB; basic 1/4/1 GiB/4 GB; standard-1 1/2/4 GiB/8 GB; standard-2 1/6 GiB/12 GB; standard-3 2/8 GiB/16 GB; standard-4 4/12 GiB/20 GB; máx. pedible 8 vCPU/24 GiB/40 GB. Cobro por 10 ms activos: CPU activa US$0,000020/vCPU-s, memoria aprovisionada US$0,0000025/GiB-s, disco US$0,00000007/GB-s; Workers Paid US$5/mes incluye 25 GiB-h memoria, 375 vCPU-min, 200 GB-h disco; egress US$0,025/GB NA/EU con 1 TB incluido (US$0,04–0,05 otras regiones). enableInternet:false por defecto: solo salen pedidos interceptados con interceptOutboundHttps (el Worker inyecta el token; nunca dentro del sandbox). Inactividad: la instancia sigue hasta setInactivityTimeout (máx. 6 h), destroy(), salida del proceso principal o evento de plataforma; código corriendo no cuenta como actividad (usar alarma para keep-alive). Snapshots (beta pública, gratis por ahora; máx. 20 GB; retención 30 días) salvan solo disco, no memoria/procesos. Todo proceso adentro es root: el sandbox es la unidad de confianza; snapshots y .git/config retienen secretos; previews en dominio separado.
- Dynamic Workers (solo Workers Paid): isolates V8/Wasm para JS/TS/Python/Wasm generado; sin procesos hijos ni addons nativos; no heredan bindings/credenciales; globalOutbound:null corta fetch/connect; reciben métodos tipados como capacidades. Cobro: 1.000 DW únicos/mes incluidos, +US$0,002 por DW/día; requests y CPU a tarifa Workers.
- Sandbox SDK (@cloudflare/sandbox v1) envuelve DO + Container: shell, archivos, procesos, PTY, previews, snapshots a R2, tokens de egress. Docs: developers.cloudflare.com/sandbox.
- Code Mode (experimental): el modelo escribe JS contra métodos tipados (tools MCP, OpenAPI, conectores) que corre en un Dynamic Worker y devuelve solo el resultado; descubrimiento progresivo con codemode.search()/describe(); reduce contexto y superficie.
- MCP hospedado: createMcpHandler de Agents SDK (stateless; estado en KV/D1/DO) + Workers OAuth Provider. McpAgent (DO por sesión) está deprecado.

Veredicto: mejor opción si ya vivís en Workers y querés una sola plataforma para MCP remoto + estado/presupuesto (DO) + Linux (Container) + composición barata (Dynamic Workers). Contras: Containers/Dynamic Workers/Code Mode no están en Free; snapshots y Code Mode beta/experimental; la seguridad multi-tenant depende de no mezclar usuarios en un sandbox; context-router necesitaría Container (no isolate) por Node/Turso/ONNX/disco.
