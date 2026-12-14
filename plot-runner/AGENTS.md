# Atrium Plot Runner (`plot-runner/`) — Agent Guide

Load this guide only when modifying files under `plot-runner/`. See root [`AGENTS.md`](../AGENTS.md) for repo-wide rules.

---

## 1. Architecture & Purpose

- `plot_runner.py` is an isolated HTTP/CLI Python execution service that renders AI-generated Matplotlib/NumPy/SciPy scripts into sanitized SVG or PNG figures for `PlotRunnerService.cs` (`render_plot` tool).
- In Docker Compose (`docker-compose.yml`), it runs on an **internal-only** network (`internal_plot`, zero internet egress), with `read_only: true`, `/tmp` `noexec,nosuid` tmpfs, `cap_drop: ALL`, `no-new-privileges:true`, `mem_limit: 512m`, and `pids_limit: 64`.

---

## 2. Security Invariants (Never Weaken)

- **AST allowlist & blocklist:** Keep `ALLOWED_IMPORTS`, `FORBIDDEN_NAMES`, and `FORBIDDEN_ATTRS` strict. Never allow `os`, `sys`, `subprocess`, `socket`, `pathlib`, `io`, `importlib`, `open`, `eval`, `exec`, or frame/dunder introspection.
- **Child process isolation:** User code runs in a child process with restricted builtins, safe import shim, resource limits, and hard timeout (`DEFAULT_TIMEOUT_SECONDS = 10.0`, `MAX_OUTPUT_BYTES = 2 MiB`).
- **SVG sanitization:** Always reject XML entity declarations (`<!ENTITY`) and strip `<script>`, `on*` event handlers, external `href`/`xlink:href`, unsafe `data:` URIs, and unsafe inline styles before returning SVG output.

---

## 3. Verification

```bash
python3 -m unittest discover -s plot-runner -p "test_*.py" -v
```

*(Note: `test_live_matplotlib_render_svg_and_png` skips cleanly when `matplotlib` is not installed locally; inside the container image `requirements.txt` installs it.)*

- **Mandatory doc update:** If you change endpoints, env vars, limits, or allowed libraries, update `docs/architecture/modules.md`, `docs/deployment.md`, and this file, then run `npm run check:docs`.
