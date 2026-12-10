import base64
import importlib.util
import json
import os
import sys
import threading
import time
import unittest
import urllib.request

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

HAS_MATPLOTLIB = importlib.util.find_spec("matplotlib") is not None

import plot_runner  # noqa: E402


class PlotRunnerAstTests(unittest.TestCase):
    def test_ast_rejects_forbidden_imports_and_builtins(self):
        forbidden_snippets = [
            ("import os", "os"),
            ("import subprocess", "subprocess"),
            ("import socket", "socket"),
            ("from pathlib import Path", "pathlib"),
            ("__import__('os')", "__import__"),
            ("open('/etc/passwd')", "open"),
            ("eval('1+1')", "eval"),
            ("exec('x=1')", "exec"),
            ("compile('x=1', '<x>', 'exec')", "compile"),
            ("getattr(object, '__subclasses__')()", "getattr"),
            ("globals()", "globals"),
            ("locals()", "locals"),
            ("vars()", "vars"),
            ("().__class__.__bases__[0].__subclasses__()", "__"),
            ("from matplotlib import os", "os"),
            ("import matplotlib.pyplot as plt\nplt.os", "os"),
            ("import matplotlib.pyplot as plt\nplt.os.system('id')", "system"),
            ("f'{().__class__}'", "__"),
            ("from . import secret", "relative"),
            ("from math import *", "wildcard"),
            ("from mpl_toolkits import evil", "mpl_toolkits"),
            ("import matplotlib.pyplot as plt\nplt.savefig('/tmp/x.svg')", "savefig"),
            ("import numpy as np\nnp.load('/etc/passwd')", "load"),
            ("def f():\n    yield 1\ng = f()\ng.gi_frame", "gi_frame"),
            ("def f():\n    yield 1\ng = f()\ng.gi_frame.f_builtins", "f_builtins"),
            ("match ZeroDivisionError():\n    case ZeroDivisionError(__traceback__=tb):\n        pass", "__traceback__"),
            ("import numpy as np\nmatch np.array([1]):\n    case np.ndarray(ctypes=c):\n        pass", "ctypes"),
            ("from matplotlib import cbook", "cbook"),
            ("from matplotlib import style", "style"),
            ("from matplotlib import animation", "animation"),
            ("from numpy import f2py", "f2py"),
            ("from numpy import ctypeslib", "ctypeslib"),
            ("from scipy import io", "io"),
            ("from matplotlib.pyplot import time", "time"),
            ("import matplotlib.pyplot as plt\nplt.style", "style"),
            ("import matplotlib.pyplot as plt\nplt.style.use('default')", "use"),
            ("import matplotlib.pyplot as plt\nfig = plt.figure()\nfig.canvas", "canvas"),
            ("import matplotlib.pyplot as plt\nfig = plt.figure()\nfig.canvas.print_svg('/tmp/x.svg')", "print_svg"),
            ("import matplotlib as mpl\nmpl.cbook", "cbook"),
            ("import matplotlib as mpl\nmpl.cbook.open_file_cm('/etc/passwd')", "open_file_cm"),
        ]
        for code, expected_hint in forbidden_snippets:
            with self.subTest(code=code):
                ok, err = plot_runner.validate_plot_ast(code)
                self.assertFalse(ok, f"Expected validation failure for: {code}")
                self.assertIsNotNone(err)
                self.assertTrue(len(err.strip()) > 0)
                self.assertIn(expected_hint, err.lower())

    def test_ast_allows_matplotlib_numpy_math(self):
        allowed_snippets = [
            "import numpy as np\nimport matplotlib.pyplot as plt\nimport math\nx = np.linspace(0, 2 * math.pi, 100)\nplt.plot(x, np.sin(x))",
            "from scipy.stats import norm\nimport matplotlib.pyplot as plt\nx = [1, 2, 3]\nplt.plot(x, norm.pdf(x))",
            "from mpl_toolkits.mplot3d import Axes3D\nimport matplotlib.pyplot as plt\nfig = plt.figure()\nax = fig.add_subplot(111, projection='3d')",
            "import statistics, itertools, fractions, decimal, colorsys",
        ]
        for code in allowed_snippets:
            with self.subTest(code=code):
                ok, err = plot_runner.validate_plot_ast(code)
                self.assertTrue(ok, f"Expected allowed script to pass, got error: {err}")
                self.assertIsNone(err)


class PlotRunnerSvgSanitizerTests(unittest.TestCase):
    def test_svg_sanitizer_strips_script_and_event_handlers(self):
        dirty_svg = (
            b'<?xml version="1.0" encoding="utf-8"?>'
            b'<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">'
            b'<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" '
            b'viewBox="0 0 100 100" onload="alert(1)">'
            b"<script>alert(1)</script>"
            b"<g><script>alert(2)</script>"
            b'<path d="M 0 0 L 10 10" onclick="evil()" stroke="#111" />'
            b'<a xlink:href="javascript:alert(3)"><rect width="10" height="10" /></a>'
            b"<foreignObject><body><script>alert(4)</script></body></foreignObject>"
            b"</g>"
            b"</svg>"
        )

        cleaned = plot_runner.sanitize_svg(dirty_svg).decode("utf-8")
        lower = cleaned.lower()

        self.assertNotIn("<script", lower)
        self.assertNotIn("alert(", lower)
        self.assertNotIn("onload", lower)
        self.assertNotIn("onclick", lower)
        self.assertNotIn("javascript:", lower)
        self.assertNotIn("foreignobject", lower)
        self.assertIn("<svg", lower)
        self.assertIn("<path", lower)
        self.assertIn("M 0 0 L 10 10", cleaned)

    def test_svg_sanitizer_strips_unsafe_style_and_preserves_safe_matplotlib_style(self):
        svg = (
            b'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 50 50">'
            b'<style type="text/css">*{stroke-linejoin: round} @import url("https://evil.test/x.css"); a{behavior:url(https://evil.test)}</style>'
            b'<path d="M0 0 L50 50" style="stroke: #222; background: url(javascript:alert(1))" />'
            b"</svg>"
        )
        cleaned = plot_runner.sanitize_svg(svg).decode("utf-8")
        self.assertIn("stroke-linejoin: round", cleaned)
        self.assertNotIn("@import", cleaned.lower())
        self.assertNotIn("behavior:", cleaned.lower())
        self.assertNotIn("javascript:", cleaned.lower())
        self.assertIn("M0 0 L50 50", cleaned)

    def test_svg_sanitizer_strips_external_href_and_unsafe_data_uri_keeps_safe_image(self):
        svg = (
            b'<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">'
            b'<image href="data:image/png;base64,iVBORw0KGgo=" width="10" height="10"/>'
            b'<image xlink:href="data:text/html;base64,PHNjcmlwdD4=" width="10" height="10"/>'
            b'<a href="https://evil.example/phish"><rect width="5" height="5"/></a>'
            b"</svg>"
        )
        cleaned = plot_runner.sanitize_svg(svg).decode("utf-8")
        self.assertIn("data:image/png;base64,iVBORw0KGgo=", cleaned)
        self.assertNotIn("data:text/html", cleaned.lower())
        self.assertNotIn("https://evil.example", cleaned.lower())

    def test_svg_sanitizer_rejects_entity_declarations(self):
        xxe_svg = b'<!DOCTYPE svg [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><svg>&xxe;</svg>'
        with self.assertRaises(ValueError):
            plot_runner.sanitize_svg(xxe_svg)


class PlotRunnerExecutionTests(unittest.TestCase):
    def test_timeout_terminates_infinite_loop(self):
        started = time.monotonic()
        result = plot_runner.execute_plot(
            "while True:\n    pass\n",
            fmt="svg",
            width_inches=7.0,
            height_inches=4.5,
            timeout_sec=0.8,
        )
        elapsed = time.monotonic() - started

        self.assertLess(elapsed, 3.0)
        self.assertFalse(result.get("ok"))
        self.assertIn("timeout", result.get("error", "").lower())

    def test_http_server_health_and_validation_error(self):
        server = plot_runner.ThreadingHTTPServer(("127.0.0.1", 0), plot_runner.PlotRunnerHandler)
        port = server.server_address[1]
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            with urllib.request.urlopen(f"http://127.0.0.1:{port}/health", timeout=2) as res:
                self.assertEqual(res.status, 200)
                health = json.loads(res.read().decode("utf-8"))
                self.assertTrue(health["ok"])

            req = urllib.request.Request(
                f"http://127.0.0.1:{port}/render",
                data=json.dumps({"code": "import os\nos.system('id')", "format": "svg"}).encode("utf-8"),
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            with urllib.request.urlopen(req, timeout=3) as res:
                self.assertEqual(res.status, 200)
                body = json.loads(res.read().decode("utf-8"))
                self.assertFalse(body["ok"])
                self.assertIn("os", body["error"].lower())
        finally:
            server.shutdown()
            server.server_close()

    def test_cli_mode_handles_validation_and_malformed_json(self):
        import subprocess

        script_path = os.path.join(SCRIPT_DIR, "plot_runner.py")
        proc = subprocess.run(
            [sys.executable, "-I", script_path, "--cli"],
            input=json.dumps({"code": "import os\nos.system('id')", "format": "svg"}),
            text=True,
            capture_output=True,
            timeout=5,
            check=True,
        )
        parsed = json.loads(proc.stdout.strip())
        self.assertFalse(parsed["ok"])
        self.assertIn("os", parsed["error"].lower())

        bad_proc = subprocess.run(
            [sys.executable, "-I", script_path, "--cli"],
            input="{not valid json",
            text=True,
            capture_output=True,
            timeout=5,
            check=True,
        )
        bad_parsed = json.loads(bad_proc.stdout.strip())
        self.assertFalse(bad_parsed["ok"])
        self.assertIn("json", bad_parsed["error"].lower())

    def test_child_runtime_restricts_builtins_and_safe_import(self):
        import subprocess
        import tempfile

        script_path = os.path.join(SCRIPT_DIR, "plot_runner.py")
        blocked_runtime_snippets = [
            ("open('/etc/passwd')", "NameError"),
            ("eval('1+1')", "NameError"),
            ("exec('x=1')", "NameError"),
            ("getattr(1, '__class__')", "NameError"),
            ("__import__('os')", "ImportError"),
            ("from matplotlib import cbook", "ImportError"),
            ("from numpy import f2py", "ImportError"),
        ]

        for snippet, expected_err in blocked_runtime_snippets:
            with self.subTest(snippet=snippet):
                with tempfile.TemporaryDirectory() as tmp_dir:
                    job_path = os.path.join(tmp_dir, "job.json")
                    out_path = os.path.join(tmp_dir, "out.svg")
                    with open(job_path, "w", encoding="utf-8") as fh:
                        json.dump(
                            {
                                "code": snippet,
                                "outPath": out_path,
                                "format": "svg",
                                "widthInches": 7.0,
                                "heightInches": 4.5,
                                "timeoutSeconds": 5.0,
                                "maxOutputBytes": 1000000,
                            },
                            fh,
                        )
                    proc = subprocess.run(
                        [sys.executable, "-I", script_path, "--exec-child", job_path],
                        text=True,
                        capture_output=True,
                        timeout=5,
                        check=False,
                    )
                    self.assertNotEqual(proc.returncode, 0)
                    self.assertIn(expected_err, proc.stderr)
                    if expected_err == "ImportError":
                        self.assertIn("not allowed", proc.stderr.lower())

        # Allowed stdlib math works under restricted __builtins__
        with tempfile.TemporaryDirectory() as tmp_dir:
            job_path = os.path.join(tmp_dir, "job.json")
            out_path = os.path.join(tmp_dir, "out.svg")
            with open(job_path, "w", encoding="utf-8") as fh:
                json.dump(
                    {
                        "code": "import math\nvals = [round(math.sin(x), 3) for x in range(3)]\nassert len(vals) == 3",
                        "outPath": out_path,
                        "format": "svg",
                        "widthInches": 7.0,
                        "heightInches": 4.5,
                        "timeoutSeconds": 5.0,
                        "maxOutputBytes": 1000000,
                    },
                    fh,
                )
            proc = subprocess.run(
                [sys.executable, "-I", script_path, "--exec-child", job_path],
                text=True,
                capture_output=True,
                timeout=5,
                check=False,
            )
            self.assertNotIn("NameError", proc.stderr)
            self.assertNotIn("ImportError", proc.stderr)
            self.assertNotIn("AssertionError", proc.stderr)

    @unittest.skipUnless(HAS_MATPLOTLIB, "matplotlib not installed locally")
    def test_live_matplotlib_render_svg_and_png(self):
        code = (
            "import numpy as np\n"
            "import matplotlib.pyplot as plt\n"
            "x = np.linspace(0, 2 * np.pi, 50)\n"
            "fig, ax = plt.subplots()\n"
            "ax.plot(x, np.sin(x))\n"
            "ax.set_title('Sine')\n"
        )
        svg_res = plot_runner.execute_plot(code, fmt="svg", width_inches=6.0, height_inches=4.0, timeout_sec=10.0)
        self.assertTrue(svg_res["ok"], svg_res.get("error"))
        self.assertEqual(svg_res["contentType"], "image/svg+xml")
        svg_text = base64.b64decode(svg_res["dataBase64"]).decode("utf-8")
        self.assertIn("<svg", svg_text.lower())

        png_res = plot_runner.execute_plot(code, fmt="png", width_inches=6.0, height_inches=4.0, timeout_sec=10.0)
        self.assertTrue(png_res["ok"], png_res.get("error"))
        self.assertEqual(png_res["contentType"], "image/png")
        png_bytes = base64.b64decode(png_res["dataBase64"])
        self.assertTrue(png_bytes.startswith(b"\x89PNG\r\n\x1a\n"))


if __name__ == "__main__":
    unittest.main()
