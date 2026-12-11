import argparse
import ast
import base64
import builtins as _builtins
import importlib.util
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import math
import os
import re
import resource
import shutil
import signal
import subprocess
import sys
import tempfile
import types as _types
import xml.etree.ElementTree as ET


DEFAULT_PORT = 8090
DEFAULT_TIMEOUT_SECONDS = 10.0
DEFAULT_WIDTH_INCHES = 7.0
DEFAULT_HEIGHT_INCHES = 4.5
MAX_CODE_CHARS = 50_000
MAX_REQUEST_BYTES = 512 * 1024
MAX_OUTPUT_BYTES = 2 * 1024 * 1024

ALLOWED_IMPORTS = frozenset({
    "matplotlib",
    "matplotlib.pyplot",
    "matplotlib.patches",
    "matplotlib.ticker",
    "matplotlib.colors",
    "matplotlib.cm",
    "mpl_toolkits.mplot3d",
    "numpy",
    "scipy",
    "scipy.stats",
    "scipy.signal",
    "scipy.optimize",
    "scipy.interpolate",
    "math",
    "statistics",
    "itertools",
    "fractions",
    "decimal",
    "colorsys",
})

FORBIDDEN_NAMES = frozenset({
    "__import__",
    "eval",
    "exec",
    "compile",
    "open",
    "input",
    "breakpoint",
    "globals",
    "locals",
    "vars",
    "getattr",
    "setattr",
    "delattr",
    "dir",
    "help",
    "exit",
    "quit",
    "memoryview",
    "object",
    "type",
    "__builtins__",
    "__loader__",
    "__spec__",
    "__package__",
    "__name__",
    "__file__",
    "__doc__",
    "__cached__",
})

FORBIDDEN_ATTRS = frozenset({
    "gi_frame",
    "gi_code",
    "gi_yieldfrom",
    "cr_frame",
    "cr_code",
    "cr_await",
    "ag_frame",
    "ag_code",
    "ag_await",
    "f_builtins",
    "f_globals",
    "f_locals",
    "f_back",
    "f_code",
    "func_globals",
    "func_code",
    "func_closure",
    "func_defaults",
    "tb_frame",
    "tb_next",
    "im_func",
    "im_self",
    "im_class",
    "mro",
    "subclasses",
    "ctypeslib",
    "ctypes",
    "os",
    "sys",
    "subprocess",
    "socket",
    "pathlib",
    "shutil",
    "importlib",
    "builtins",
    "backends",
    "io",
    "tempfile",
    "inspect",
    "types",
    "gc",
    "pickle",
    "marshal",
    "codecs",
    "urllib",
    "http",
    "threading",
    "multiprocessing",
    "signal",
    "resource",
    "pty",
    "fcntl",
    "glob",
    "savefig",
    "imsave",
    "imread",
    "loadtxt",
    "genfromtxt",
    "savetxt",
    "fromregex",
    "fromfile",
    "tofile",
    "save",
    "savez",
    "savez_compressed",
    "load",
    "memmap",
    "rc_file",
    "rc_params_from_file",
    "get_sample_data",
    "DataSource",
    "system",
    "popen",
    "spawn",
    "style",
    "canvas",
    "cbook",
    "f2py",
    "testing",
    "tests",
    "mlab",
    "image",
    "font_manager",
    "rcsetup",
    "animation",
    "texmanager",
    "dviread",
    "afm",
    "type1font",
    "sphinxext",
    "datasets",
    "misc",
    "distutils",
    "compat",
    "core",
    "lib",
    "emath",
    "rec",
    "char",
    "records",
    "arrayprint",
    "print_figure",
    "print_svg",
    "print_png",
    "print_pdf",
    "print_eps",
    "print_ps",
    "print_raw",
    "print_rgba",
    "print_jpg",
    "print_jpeg",
    "print_tif",
    "print_tiff",
    "print_webp",
    "open_file_cm",
    "to_filehandle",
    "use",
    "get_include",
    "show_config",
    "test",
})

PACKAGE_ALLOWED_FROM: dict[str, frozenset[str]] = {
    "matplotlib": frozenset({"pyplot", "patches", "ticker", "colors", "cm", "rcParams", "cycler"}),
    "scipy": frozenset({"stats", "signal", "optimize", "interpolate"}),
    "mpl_toolkits": frozenset({"mplot3d"}),
}

FORBIDDEN_NUMPY_SYMBOLS = frozenset({
    "f2py",
    "ctypeslib",
    "testing",
    "distutils",
    "compat",
    "core",
    "lib",
    "emath",
    "rec",
    "char",
    "records",
    "arrayprint",
    "format",
    "get_include",
    "show_config",
    "test",
    "memmap",
    "DataSource",
})

SAFE_NUMPY_SUBMODULES = frozenset({
    "numpy.linalg",
    "numpy.fft",
    "numpy.random",
    "numpy.polynomial",
})

FORBIDDEN_IMPORTED_SYMBOLS = frozenset({
    "time",
    "logging",
    "functools",
    "contextlib",
    "re",
    "json",
    "operator",
    "warnings",
    "traceback",
    "linecache",
})

FORBIDDEN_SVG_TAGS = frozenset({
    "script",
    "foreignobject",
    "iframe",
    "object",
    "embed",
    "applet",
    "meta",
    "link",
    "base",
    "animate",
    "set",
    "animatemotion",
    "animatetransform",
    "handler",
    "listener",
})

URI_ATTRS = frozenset({"href", "src", "action", "formaction", "data", "poster", "background", "base", "ping"})
URL_REF_ATTRS = frozenset({"fill", "stroke", "clip-path", "mask", "filter", "marker-start", "marker-mid", "marker-end"})
LOCAL_FRAGMENT_RE = re.compile(r"^#[A-Za-z_][\w.-]*$")
SAFE_DATA_IMAGE_RE = re.compile(r"^data:image/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$", re.IGNORECASE)
SAFE_LOCAL_URL_RE = re.compile(r"^url\(\s*#[A-Za-z_][\w.-]*\s*\)$", re.IGNORECASE)
CSS_URL_RE = re.compile(r"url\s*\([^)]*\)", re.IGNORECASE)
XML_DECL_RE = re.compile(r"^\s*<\?xml\b[^?]*\?>\s*", re.IGNORECASE)
SAFE_SVG_DOCTYPE_RE = re.compile(r"^\s*<!DOCTYPE\s+svg\b[^\[>]*>\s*", re.IGNORECASE)


def validate_plot_ast(code: str) -> tuple[bool, str | None]:
    if not isinstance(code, str) or not code.strip():
        return False, "Python plot code must be a non-empty string."
    if len(code) > MAX_CODE_CHARS:
        return False, f"Python plot code exceeds maximum length of {MAX_CODE_CHARS} characters."

    try:
        tree = ast.parse(code, mode="exec")
    except SyntaxError as exc:
        return False, f"SyntaxError: {exc.msg} (line {exc.lineno})"

    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                if alias.name not in ALLOWED_IMPORTS:
                    return False, f"Import '{alias.name}' is not allowed."

        elif isinstance(node, ast.ImportFrom):
            if node.level != 0 or not node.module:
                return False, "Relative imports are not allowed."
            for alias in node.names:
                if alias.name == "*":
                    return False, "Wildcard imports ('*') are not allowed."
                if alias.name.startswith("_"):
                    return False, f"Importing private or dunder symbol '{alias.name}' is not allowed."
                if alias.name in FORBIDDEN_NAMES or alias.name in FORBIDDEN_ATTRS or alias.name in FORBIDDEN_IMPORTED_SYMBOLS:
                    return False, f"Importing '{alias.name}' from '{node.module}' is not allowed."
                if node.module in PACKAGE_ALLOWED_FROM:
                    if alias.name not in PACKAGE_ALLOWED_FROM[node.module]:
                        return False, f"Importing '{alias.name}' from '{node.module}' is not allowed."
                    continue
                if node.module not in ALLOWED_IMPORTS:
                    return False, f"Import from '{node.module}' is not allowed."
                if node.module == "numpy" and alias.name in FORBIDDEN_NUMPY_SYMBOLS:
                    return False, f"Importing '{alias.name}' from 'numpy' is not allowed."

        elif isinstance(node, ast.Name):
            if node.id in FORBIDDEN_NAMES or node.id.startswith("__"):
                return False, f"Builtin or identifier '{node.id}' is not allowed."

        elif isinstance(node, ast.Attribute):
            if node.attr.startswith("_") or node.attr in FORBIDDEN_ATTRS:
                return False, f"Attribute '{node.attr}' is not allowed."

        elif isinstance(node, ast.MatchClass):
            for attr in node.kwd_attrs:
                if attr.startswith("_") or attr in FORBIDDEN_ATTRS or attr in FORBIDDEN_NAMES:
                    return False, f"Match attribute '{attr}' is not allowed."

        elif isinstance(node, (ast.MatchAs, ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
            if isinstance(node.name, str) and (node.name in FORBIDDEN_NAMES or node.name.startswith("__")):
                return False, f"Identifier '{node.name}' is not allowed."

        elif isinstance(node, ast.MatchStar):
            if isinstance(node.name, str) and (node.name in FORBIDDEN_NAMES or node.name.startswith("__")):
                return False, f"Identifier '{node.name}' is not allowed."

        elif isinstance(node, ast.MatchMapping):
            if isinstance(node.rest, str) and (node.rest in FORBIDDEN_NAMES or node.rest.startswith("__")):
                return False, f"Identifier '{node.rest}' is not allowed."

        elif isinstance(node, ast.arg):
            if node.arg in FORBIDDEN_NAMES or node.arg.startswith("__"):
                return False, f"Argument name '{node.arg}' is not allowed."

        elif isinstance(node, (ast.Global, ast.Nonlocal)):
            for ident in node.names:
                if ident in FORBIDDEN_NAMES or ident.startswith("__"):
                    return False, f"Identifier '{ident}' is not allowed."

    return True, None


def _local_name(tag_or_attr: str) -> str:
    if "}" in tag_or_attr:
        return tag_or_attr.rsplit("}", 1)[1].lower()
    if ":" in tag_or_attr:
        return tag_or_attr.rsplit(":", 1)[1].lower()
    return tag_or_attr.lower()


def _has_forbidden_css_tokens(value: str) -> bool:
    if any(tok in value for tok in ("\\", "/*", "*/", "@", "<", ">")):
        return True
    compact = re.sub(r"[\x00-\x20]+", "", value).lower()
    if any(bad in compact for bad in ("javascript:", "vbscript:", "data:", "expression(", "behavior:", "-moz-binding", "image-set(")):
        return True
    url_matches = CSS_URL_RE.findall(value)
    for token in url_matches:
        if not SAFE_LOCAL_URL_RE.match(token):
            return True
    if re.search(r"\burl\s*\(", value, re.IGNORECASE) and not url_matches:
        return True
    return False


def _sanitize_style_attr(raw_style: str) -> str | None:
    safe_decls: list[str] = []
    for part in raw_style.split(";"):
        trimmed = part.strip()
        if not trimmed or ":" not in trimmed:
            continue
        prop, val = trimmed.split(":", 1)
        prop = prop.strip().lower()
        val = val.strip()
        if not prop or not val:
            continue
        if _has_forbidden_css_tokens(prop) or _has_forbidden_css_tokens(val):
            continue
        safe_decls.append(f"{prop}: {val}")
    return "; ".join(safe_decls) if safe_decls else None


def _sanitize_style_block(css_text: str) -> str:
    # Strip CSS comments, backslash escapes, HTML tags, and unsafe directives
    cleaned = re.sub(r"/\*.*?\*/", "", css_text, flags=re.DOTALL)
    cleaned = cleaned.replace("\\", "").replace("<", "").replace(">", "")
    cleaned = re.sub(r"@import\b[^;]*;?", "", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"expression\s*\([^)]*\)", "", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"(?:javascript|vbscript|data|behavior|-moz-binding)\s*:", "", cleaned, flags=re.IGNORECASE)

    def _replace_url(match: re.Match[str]) -> str:
        token = match.group(0)
        return token if SAFE_LOCAL_URL_RE.match(token) else "none"

    cleaned = CSS_URL_RE.sub(_replace_url, cleaned)
    return cleaned


def _sanitize_svg_element(elem: ET.Element) -> None:
    local_tag = _local_name(elem.tag)

    for attr_name in list(elem.attrib.keys()):
        local_attr = _local_name(attr_name)
        val = elem.attrib[attr_name].strip()

        if local_attr.startswith("on"):
            del elem.attrib[attr_name]
            continue

        if local_attr in URI_ATTRS:
            if local_attr == "href":
                if LOCAL_FRAGMENT_RE.match(val):
                    continue
                if local_tag == "image" and SAFE_DATA_IMAGE_RE.match(val):
                    continue
            del elem.attrib[attr_name]
            continue

        if local_attr == "style":
            cleaned_style = _sanitize_style_attr(val)
            if cleaned_style:
                elem.attrib[attr_name] = cleaned_style
            else:
                del elem.attrib[attr_name]
            continue

        if local_attr in URL_REF_ATTRS and _has_forbidden_css_tokens(val):
            del elem.attrib[attr_name]
            continue

        compact = re.sub(r"[\x00-\x20]+", "", val).lower()
        if any(bad in compact for bad in ("javascript:", "vbscript:", "data:text/html", "data:image/svg")):
            del elem.attrib[attr_name]
            continue

    if local_tag == "style" and elem.text:
        elem.text = _sanitize_style_block(elem.text)

    for child in list(elem):
        if _local_name(child.tag) in FORBIDDEN_SVG_TAGS:
            elem.remove(child)
        else:
            _sanitize_svg_element(child)


def sanitize_svg(svg_bytes: bytes) -> bytes:
    if not svg_bytes:
        raise ValueError("Empty SVG output.")

    text = svg_bytes.decode("utf-8")
    if "<!ENTITY" in text.upper():
        raise ValueError("Unsafe SVG entity declaration.")

    text = XML_DECL_RE.sub("", text, count=1)
    text = SAFE_SVG_DOCTYPE_RE.sub("", text, count=1)
    if "<!DOCTYPE" in text.upper():
        raise ValueError("Unsafe SVG DOCTYPE declaration.")

    ET.register_namespace("", "http://www.w3.org/2000/svg")
    ET.register_namespace("xlink", "http://www.w3.org/1999/xlink")

    root = ET.fromstring(text)
    if _local_name(root.tag) != "svg":
        raise ValueError("SVG output root element must be <svg>.")

    _sanitize_svg_element(root)
    return ET.tostring(root, encoding="utf-8", xml_declaration=False)


def _clamp_rlimit(limit_name: int, requested_soft: int) -> None:
    try:
        soft, hard = resource.getrlimit(limit_name)
        if hard == resource.RLIM_INFINITY:
            target = requested_soft
        else:
            target = min(requested_soft, hard)
        if soft == resource.RLIM_INFINITY or soft > target:
            resource.setrlimit(limit_name, (target, hard))
    except (OSError, ValueError):
        pass


def _safe_import(
    name: str,
    globals: object = None,
    locals: object = None,
    fromlist: tuple[str, ...] | list[str] = (),
    level: int = 0,
) -> object:
    if level != 0:
        raise ImportError("Relative imports are not allowed.")

    if name == "mpl_toolkits":
        if not fromlist or any(
            not isinstance(sym, str) or f"mpl_toolkits.{sym}" not in ALLOWED_IMPORTS
            for sym in fromlist
        ):
            raise ImportError("Import 'mpl_toolkits' is not allowed.")
    elif not isinstance(name, str) or name not in ALLOWED_IMPORTS:
        raise ImportError(f"Import '{name}' is not allowed.")

    if fromlist:
        for sym in fromlist:
            if not isinstance(sym, str) or sym == "*" or sym.startswith("_"):
                raise ImportError(f"Importing '{sym}' from '{name}' is not allowed.")
            if sym in FORBIDDEN_NAMES or sym in FORBIDDEN_ATTRS or sym in FORBIDDEN_IMPORTED_SYMBOLS:
                raise ImportError(f"Importing '{sym}' from '{name}' is not allowed.")
            if name in PACKAGE_ALLOWED_FROM and sym not in PACKAGE_ALLOWED_FROM[name]:
                raise ImportError(f"Importing '{sym}' from '{name}' is not allowed.")
            if name == "numpy" and sym in FORBIDDEN_NUMPY_SYMBOLS:
                raise ImportError(f"Importing '{sym}' from 'numpy' is not allowed.")

    # Import with empty globals/locals so loaded modules retain real builtins.
    module = _builtins.__import__(name, {}, {}, fromlist, 0)

    if fromlist:
        for sym in fromlist:
            val = getattr(module, sym, None)
            if isinstance(val, _types.ModuleType):
                sub_name = val.__name__
                if sub_name not in ALLOWED_IMPORTS and not (
                    name == "numpy" and sub_name in SAFE_NUMPY_SUBMODULES
                ):
                    raise ImportError(f"Importing submodule '{sub_name}' is not allowed.")

    return module


def _build_safe_builtins() -> dict[str, object]:
    safe_names = (
        "True", "False", "None", "Ellipsis", "NotImplemented",
        "abs", "all", "any", "ascii", "bin", "bool", "bytes",
        "callable", "chr", "complex", "dict", "divmod", "enumerate",
        "filter", "float", "format", "frozenset", "hash", "hex",
        "int", "isinstance", "issubclass", "iter", "len", "list",
        "map", "max", "min", "next", "oct", "ord", "pow", "print",
        "range", "repr", "reversed", "round", "set", "slice",
        "sorted", "str", "sum", "tuple", "zip",
        "Exception", "ValueError", "TypeError", "IndexError",
        "KeyError", "ZeroDivisionError", "ArithmeticError",
        "OverflowError", "FloatingPointError", "RuntimeError",
        "StopIteration", "AssertionError", "LookupError",
        "ImportError", "NameError",
    )
    safe: dict[str, object] = {name: getattr(_builtins, name) for name in safe_names}
    safe["__import__"] = _safe_import
    return safe


def _run_child_job(job_path: str) -> int:
    with open(job_path, "r", encoding="utf-8") as fh:
        job = json.load(fh)

    code: str = job["code"]
    out_path: str = job["outPath"]
    fmt: str = job["format"]
    width_inches: float = float(job["widthInches"])
    height_inches: float = float(job["heightInches"])
    cpu_seconds: int = max(2, int(math.ceil(float(job["timeoutSeconds"])) + 1))
    max_file_bytes: int = int(job["maxOutputBytes"]) * 2

    _clamp_rlimit(resource.RLIMIT_CPU, cpu_seconds)
    _clamp_rlimit(resource.RLIMIT_FSIZE, max(4 * 1024 * 1024, max_file_bytes))
    _clamp_rlimit(resource.RLIMIT_AS, 1536 * 1024 * 1024)

    sys.argv = ["plot.py"]

    has_mpl = importlib.util.find_spec("matplotlib") is not None
    plt = None
    if has_mpl:
        import matplotlib
        matplotlib.use("Agg")
        import matplotlib.pyplot as plt_mod
        plt = plt_mod

        plt.rcParams.update({
            "figure.figsize": [width_inches, height_inches],
            "figure.dpi": 150,
            "savefig.dpi": 150,
            "savefig.bbox": "tight",
            "figure.facecolor": "none",
            "axes.facecolor": "none",
            "savefig.facecolor": "none",
            "savefig.edgecolor": "none",
            "axes.edgecolor": "#767f8c",
            "axes.labelcolor": "#767f8c",
            "text.color": "#767f8c",
            "xtick.color": "#767f8c",
            "ytick.color": "#767f8c",
            "axes.spines.top": False,
            "axes.spines.right": False,
            "axes.grid": True,
            "grid.color": "#94a3b8",
            "grid.alpha": 0.28,
            "grid.linestyle": "--",
            "figure.autolayout": True,
            "axes.prop_cycle": matplotlib.cycler(
                color=["#c25438", "#3b82f6", "#2f855a", "#d97706", "#7c3aed", "#0891b2"]
            ),
        })
        plt.show = lambda *args, **kwargs: None

    compiled = compile(code, "<plot>", "exec")
    user_globals: dict[str, object] = {
        "__name__": "__main__",
        "__builtins__": _build_safe_builtins(),
    }
    exec(compiled, user_globals)

    if plt is None:
        sys.stderr.write("matplotlib is not installed in this Python environment.\n")
        return 2

    if not plt.get_fignums():
        sys.stderr.write("No matplotlib figure was produced. Call plt.plot(...) or plt.subplots() to create a figure.\n")
        return 2

    fig = plt.gcf()
    fig.savefig(
        out_path,
        format=fmt,
        dpi=150,
        bbox_inches="tight",
        facecolor="none",
        edgecolor="none",
        transparent=True,
    )
    plt.close("all")
    return 0


def _sanitize_traceback(stderr_text: str, tmp_dir: str) -> str:
    cleaned = stderr_text.replace(tmp_dir, "<sandbox>")
    cleaned = cleaned.replace(os.path.abspath(__file__), "<runner>")
    lines = [line for line in cleaned.splitlines() if "<runner>" not in line and "_run_child_job" not in line]
    result = "\n".join(lines).strip()
    if len(result) > 4000:
        result = result[-4000:]
    return result or "Plot execution failed."


def execute_plot(
    code: str,
    fmt: str = "svg",
    width_inches: float = DEFAULT_WIDTH_INCHES,
    height_inches: float = DEFAULT_HEIGHT_INCHES,
    timeout_sec: float = DEFAULT_TIMEOUT_SECONDS,
    max_output_bytes: int = MAX_OUTPUT_BYTES,
) -> dict[str, object]:
    ok, err = validate_plot_ast(code)
    if not ok:
        return {"ok": False, "error": err or "Validation failed."}

    norm_fmt = (fmt or "svg").strip().lower()
    if norm_fmt not in ("svg", "png"):
        return {"ok": False, "error": "format must be 'svg' or 'png'."}

    try:
        w = float(width_inches)
        h = float(height_inches)
        t = float(timeout_sec)
    except (TypeError, ValueError):
        return {"ok": False, "error": "Invalid numeric plot dimensions or timeout."}

    if not (math.isfinite(w) and math.isfinite(h) and math.isfinite(t)) or w <= 0 or h <= 0 or t <= 0:
        return {"ok": False, "error": "widthInches, heightInches, and timeout must be finite positive numbers."}

    w = max(2.0, min(16.0, w))
    h = max(2.0, min(16.0, h))
    t = max(0.2, min(60.0, t))

    tmp_dir = tempfile.mkdtemp(prefix="atrium-plot-")
    try:
        mpl_config_dir = os.path.join(tmp_dir, "mpl")
        xdg_cache_dir = os.path.join(tmp_dir, "cache")
        os.makedirs(mpl_config_dir, exist_ok=True)
        os.makedirs(xdg_cache_dir, exist_ok=True)

        out_path = os.path.join(tmp_dir, f"plot.{norm_fmt}")
        job_path = os.path.join(tmp_dir, "job.json")
        with open(job_path, "w", encoding="utf-8") as fh:
            json.dump(
                {
                    "code": code,
                    "outPath": out_path,
                    "format": norm_fmt,
                    "widthInches": w,
                    "heightInches": h,
                    "timeoutSeconds": t,
                    "maxOutputBytes": max_output_bytes,
                },
                fh,
            )

        child_env = {
            "MPLBACKEND": "Agg",
            "MPLCONFIGDIR": mpl_config_dir,
            "HOME": tmp_dir,
            "XDG_CACHE_HOME": xdg_cache_dir,
            "OPENBLAS_NUM_THREADS": "1",
            "OMP_NUM_THREADS": "1",
            "MKL_NUM_THREADS": "1",
            "NUMEXPR_NUM_THREADS": "1",
            "LC_ALL": "C.UTF-8",
            "LANG": "C.UTF-8",
        }

        proc = subprocess.Popen(
            [sys.executable, "-I", os.path.abspath(__file__), "--exec-child", job_path],
            stdin=subprocess.DEVNULL,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            env=child_env,
            cwd=tmp_dir,
            start_new_session=True,
        )

        try:
            _, stderr_bytes = proc.communicate(timeout=t)
        except subprocess.TimeoutExpired:
            try:
                os.killpg(proc.pid, signal.SIGKILL)
            except OSError:
                proc.kill()
            proc.communicate()
            return {"ok": False, "error": f"Execution timeout after {t:g}s."}

        if proc.returncode != 0:
            sigxcpu = getattr(signal, "SIGXCPU", None)
            if sigxcpu is not None and proc.returncode == -sigxcpu:
                return {"ok": False, "error": f"Execution timeout: CPU limit exceeded ({t:g}s)."}
            stderr_text = stderr_bytes.decode("utf-8", errors="replace")
            return {"ok": False, "error": _sanitize_traceback(stderr_text, tmp_dir)}

        if not os.path.isfile(out_path):
            return {"ok": False, "error": "Plot runner did not generate an output file."}

        with open(out_path, "rb") as fh:
            raw_bytes = fh.read(max_output_bytes + 1)

        if len(raw_bytes) == 0:
            return {"ok": False, "error": "Generated plot output was empty."}
        if len(raw_bytes) > max_output_bytes:
            return {"ok": False, "error": f"Generated plot exceeds max output size of {max_output_bytes} bytes."}

        if norm_fmt == "svg":
            try:
                raw_bytes = sanitize_svg(raw_bytes)
            except (ET.ParseError, ValueError, UnicodeDecodeError) as exc:
                return {"ok": False, "error": f"Generated SVG failed sanitization: {exc}"}
            content_type = "image/svg+xml"
        else:
            if not raw_bytes.startswith(b"\x89PNG\r\n\x1a\n"):
                return {"ok": False, "error": "Generated PNG output was invalid."}
            content_type = "image/png"

        return {
            "ok": True,
            "contentType": content_type,
            "dataBase64": base64.b64encode(raw_bytes).decode("ascii"),
        }
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)


def _handle_render_payload(
    payload: dict[str, object],
    timeout_sec: float = DEFAULT_TIMEOUT_SECONDS,
    max_output_bytes: int = MAX_OUTPUT_BYTES,
) -> dict[str, object]:
    if not isinstance(payload, dict):
        return {"ok": False, "error": "Request JSON must be an object."}

    code = payload.get("code")
    fmt = payload.get("format", "svg")
    width_inches = payload.get("widthInches", DEFAULT_WIDTH_INCHES)
    height_inches = payload.get("heightInches", DEFAULT_HEIGHT_INCHES)

    return execute_plot(
        code=code if isinstance(code, str) else "",
        fmt=fmt if isinstance(fmt, str) else "svg",
        width_inches=width_inches if width_inches is not None else DEFAULT_WIDTH_INCHES,
        height_inches=height_inches if height_inches is not None else DEFAULT_HEIGHT_INCHES,
        timeout_sec=timeout_sec,
        max_output_bytes=max_output_bytes,
    )


class PlotRunnerHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, format: str, *args: object) -> None:
        return

    def _send_json(self, status_code: int, body: dict[str, object]) -> None:
        encoded = json.dumps(body).encode("utf-8")
        self.send_response(status_code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(encoded)))
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(encoded)

    def do_GET(self) -> None:
        if self.path == "/health":
            self._send_json(200, {"ok": True, "status": "ok"})
            return
        self._send_json(404, {"ok": False, "error": "Not found."})

    def do_POST(self) -> None:
        if self.path != "/render":
            self._send_json(404, {"ok": False, "error": "Not found."})
            return

        content_length_raw = self.headers.get("Content-Length")
        if content_length_raw is None:
            self._send_json(400, {"ok": False, "error": "Content-Length header is required."})
            return

        try:
            content_length = int(content_length_raw)
        except ValueError:
            self._send_json(400, {"ok": False, "error": "Invalid Content-Length header."})
            return

        if content_length <= 0 or content_length > MAX_REQUEST_BYTES:
            self._send_json(400, {"ok": False, "error": "Request payload size is out of allowed bounds."})
            return

        raw_body = self.rfile.read(content_length)
        try:
            payload = json.loads(raw_body.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            self._send_json(400, {"ok": False, "error": "Invalid JSON body."})
            return

        result = _handle_render_payload(payload)
        self._send_json(200, result)


def main() -> int:
    parser = argparse.ArgumentParser(description="Atrium isolated Matplotlib plot runner")
    parser.add_argument("--cli", action="store_true", help="Read single JSON request from stdin and print JSON result.")
    parser.add_argument("--exec-child", dest="exec_child", help="Internal flag to run a validated plot job in an isolated child.")
    parser.add_argument("--host", default=os.environ.get("PLOT_RUNNER_HOST", "0.0.0.0"))
    parser.add_argument("--port", type=int, default=int(os.environ.get("PLOT_RUNNER_PORT", str(DEFAULT_PORT))))
    parser.add_argument("--timeout", type=float, default=DEFAULT_TIMEOUT_SECONDS)
    parser.add_argument("--max-bytes", type=int, default=MAX_OUTPUT_BYTES)
    args = parser.parse_args()

    if args.exec_child:
        return _run_child_job(args.exec_child)

    if args.cli:
        raw_stdin = sys.stdin.read(MAX_REQUEST_BYTES + 1)
        if len(raw_stdin) > MAX_REQUEST_BYTES:
            sys.stdout.write(json.dumps({"ok": False, "error": "Input payload exceeds maximum size."}) + "\n")
            return 0
        try:
            payload = json.loads(raw_stdin)
        except json.JSONDecodeError:
            sys.stdout.write(json.dumps({"ok": False, "error": "Invalid JSON input."}) + "\n")
            return 0
        result = _handle_render_payload(payload, timeout_sec=args.timeout, max_output_bytes=args.max_bytes)
        sys.stdout.write(json.dumps(result) + "\n")
        return 0

    server = ThreadingHTTPServer((args.host, args.port), PlotRunnerHandler)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
