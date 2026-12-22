---
type: Note
title: "GitHub Copilot CLI: sandbox local, cloud y Docker Sandboxes"
description: "# GitHub Copilot CLI: sandbox local, cloud y Docker Sandboxes No
  hay flag nativo para correr Copilot CLI dentro de Docker. Hay tres capas: 1)
  /sandbox local ..."
tags:
  - copilot-cli
  - github
  - docker-sandboxes
  - sandbox
  - mcp
generated:
  by: agent:context-router
  at: 2026-12-22T03:36:18.990Z
---

# GitHub Copilot CLI: sandbox local, cloud y Docker Sandboxes

No hay flag nativo para correr Copilot CLI dentro de Docker. Hay tres capas:

1) /sandbox local (GA 7-oct-2026): aislamiento a nivel SO vía Microsoft MXC (Seatbelt en macOS 15+, bubblewrap en Linux, ProcessContainer en Windows 11 25H2+). Apagado por defecto; /sandbox enable lo persiste en ~/.copilot/settings.json; copilot --sandbox -p lo activa por sesión. Aísla comandos de shell, búsqueda de archivos y, por defecto, MCP locales y LSP. Los MCP remotos NUNCA se sandboxean y las file tools nativas de Copilot corren fuera del sandbox del SO (política best-effort). Filesystem: RW en cwd y .git, RO resto del repo, sin home. Red: internet y red local ON por defecto; reglas allow/deny por hostname/IP/CIDR con proxy local (forzado en macOS/Linux; en Windows depende de que el programa respete el proxy); en Linux bubblewrap no aísla red local de procesos hijos. Credenciales: Git/gh y variables enmascaradas usan placeholders; el proxy inyecta el valor real solo hacia hosts HTTPS aprobados; no oculta archivos de credenciales, otras env vars ni auth de MCP remoto. Bypass por comando permitido por defecto (desactivable con sandbox.allowBypass=false). Sin cuotas de CPU/RAM/disco/tiempo: higiene local, no espacio medido.

2) copilot --cloud: sesión completa en Linux aislado y efímero de GitHub; solo interactivo (no con -p/-i); snapshots al detenerse. Tamaños Small 2 vCPU/8 GB, Medium 4/16, Large 8/32. Tarifas: US$0,000024/vCPU-s, US$0,000003/GiB-s, US$0,005/GiB-mes de snapshot. Firewall con allowlist estilo cloud agent; Tailscale para red privada. Personalización por dotfiles .copilot.

3) Docker Sandboxes: sbx run copilot (plantilla docker/sandbox-templates:copilot, token con sbx secret set github --command 'gh auth token', arranca copilot --yolo por defecto, solo config project-level). Cada sandbox es microVM con kernel propio y Docker Engine privado; workspace del host montado en la misma ruta (directo RW o --clone con host RO). Red deny por defecto con presets Locked Down / Balanced / Open; proxy en el host; sbx policy allow network host:puerto y sbx policy log. Gateway MCP propio: sbx mcp add (URL remota, OCI --local, o --command), modo dinámico por defecto (expone mcp-find/mcp-add/mcp-config-set) y modo estático con --static-mcp servidor1,servidor2 (o none) que es el recomendado para espacio medido. OAuth y API keys quedan en el credential store del host; el gateway sustituye placeholders en headers. Caveat: los servidores stdio locales corren en el host, fuera de la microVM; preferir MCP remotos HTTPS o servidores dentro de la VM. Con Docker AI Governance hay políticas Cedar (invokeTool / invokePrimordial), aprobaciones, logs y SIEM. Cómputo local no se mide; cloud sandboxes de Docker se cobran por tamaño y runtime (default 1 h).

Allowlist de tools de Copilot CLI (independiente del sandbox): --allow-tool / --deny-tool con sintaxis 'MCP_SERVER(tool_name)' o 'shell(git commit)'; patrón --allow-all-tools --deny-tool='shell(rm)' --deny-tool='MyMCP(delete_issue)'. MCP se configura en ~/.copilot/mcp-config.json, .mcp.json o .github/mcp.json. Son permisos, no metering.

Veredicto: para probar hoy usar Docker Sandboxes + --static-mcp + Locked Down; para tareas largas copilot --cloud; para multi-tenant con presupuesto propio, ir a microVM gestionada/self-hosted.
