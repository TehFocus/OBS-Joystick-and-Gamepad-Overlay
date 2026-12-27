"""Stick Overlay: shows live controller movement and buttons in OBS.

Reads every connected controller and serves a transparent overlay page and an
editor, to this computer only. Needs Python 3.9 or newer. Run with --demo to
try it without a controller.
"""
import argparse
import copy
import json
import os
import re
import sys
import threading
import time
import unicodedata
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

from readers import State, choose_reader

HERE = Path(__file__).resolve().parent
CONFIG_PATH = HERE / "config.json"            # this person's own settings
STARTER_PATH = HERE / "config.default.json"   # the layout that new users start with
DEFAULT_PORT = 8787
MIN_INTERVAL = 1 / 120  # fastest rate at which updates are sent to a page
HEARTBEAT = 1.0         # a page that hears nothing for longer fades out


# ---------------------------------------------------------------- settings

COLOR = re.compile(r"#[0-9a-fA-F]{6}")
# setting -> (default, lowest, highest); the limits are None for text and switches
SHAPES = ("rounded", "visor", "console", "slot", "headup", "scope")


def paint(name, color, second):
    """Settings of one color that can also be a gradient."""
    return {name: (color, None, None), f"{name}_gradient": (False, None, None),
            f"{name}_2": (second, None, None), f"{name}_angle": (90, 0, 360)}


LOOK = {
    **paint("color", "#38bdf8", "#a78bfa"),
    **paint("background", "#10131a", "#26334d"), "background_opacity": (0.8, 0, 1),
    **paint("outline", "#38bdf8", "#a78bfa"),
    "outline_opacity": (1, 0, 1), "outline_width": (0, 0, 20),
    **paint("detail", "#ffffff", "#38bdf8"), "detail_opacity": (1, 0, 1),
    "shadow": ("#000000", None, None), "shadow_opacity": (0, 0, 1),
    "shadow_blur": (12, 0, 100), "shadow_x": (0, -100, 100), "shadow_y": (4, -100, 100),
    "text_color": ("#ffffff", None, None), "tag_color": ("#ffffff", None, None),
    "opacity": (1, 0, 1),
    "font_size": (13, 6, 200), "tag_size": (11, 6, 200),
    "radius": (12, 0, 500),
}
ELEMENT = {
    **LOOK,
    "x": (0, -4000, 8000), "y": (0, -4000, 8000),
    "w": (100, 10, 4000), "h": (100, 10, 4000),
    "label": ("", None, None), "tag": ("", None, None),
    "show_value": (True, None, None), "fit_text": (True, None, None),
    "trail": (True, None, None), "trail_ms": (400, 50, 5000),
    "vertical": (False, None, None), "centered": (True, None, None),
}
CANVAS = {"width": (800, 50, 8000), "height": (450, 50, 8000)}
POLLING = {"realtime": (True, None, None), "rate": (30, 1, 120)}
ALIGN = ("left", "center", "right", "block")
GAMEPADS = ("xbox", "playstation", "steam", "steam2015")
SLOTS = {
    "stick": ("x", "y"), "bar": ("value",), "button": ("button",), "hat": ("hat",),
    "gamepad": (
        "left_x", "left_y", "right_x", "right_y", "left_trigger", "right_trigger", "dpad",
        "south", "east", "west", "north", "left_bumper", "right_bumper", "back", "start", "home",
        "extra", "left_stick", "right_stick", "left_pad_x", "left_pad_y", "right_pad_x",
        "right_pad_y", "left_pad", "right_pad", "touchpad", "l4", "r4", "l5", "r5"),
}


def clean(given, fields, where):
    """Return the known fields of given, checked, with defaults filled in."""
    if not isinstance(given, dict):
        raise ValueError(f"{where} must be an object")
    result = {}
    for key, (default, low, high) in fields.items():
        value = given.get(key, default)
        if low is not None:
            ok = type(value) in (int, float) and low <= value <= high
        elif isinstance(default, bool):
            ok = isinstance(value, bool)
        elif default.startswith("#"):
            ok = isinstance(value, str) and COLOR.fullmatch(value)
        else:
            ok = isinstance(value, str) and len(value) <= 200
        if not ok:
            raise ValueError(f"{where}.{key} has a value that does not fit: {value!r}")
        result[key] = value
    return result


def clean_look(given, fields, where):
    """Like clean, for settings that include a look."""
    if isinstance(given, dict):
        # Before lines and tags had their own colors, they used the text color.
        text = given.get("text_color", LOOK["text_color"][0])
        given = {"detail": text, "tag_color": text, **given}
    result = clean(given, fields, where)
    result["shape"] = given.get("shape", SHAPES[0])
    if result["shape"] not in SHAPES:
        raise ValueError(f"{where}.shape must be one of: {', '.join(SHAPES)}")
    return result


def clean_input(given, where):
    if given is None:
        return None
    texts = ("device", "device_name", "input")
    if not isinstance(given, dict) or not all(
            isinstance(given.get(key), str) and len(given[key]) <= 200 for key in texts):
        raise ValueError(f"{where} needs device, device_name and input")
    return {**{key: given[key] for key in texts}, "invert": given.get("invert") is True}


def clean_element(item, where):
    if not isinstance(item, dict) or item.get("type") not in SLOTS:
        raise ValueError(f"{where} has an unknown type")
    kind = item["type"]
    if "tag_size" not in item and type(item.get("font_size")) in (int, float):
        # Layouts made before the action tag had its own size
        scale = 0.85 if kind == "button" else 1
        item = {**item, "tag_size": max(6, round(item["font_size"] * scale, 1))}
    align = item.get("align", "center" if kind == "button" else "left")
    if align not in ALIGN:
        raise ValueError(f"{where}.align must be one of: {', '.join(ALIGN)}")
    inputs = item.get("inputs", {})
    if not isinstance(inputs, dict):
        raise ValueError(f"{where}.inputs must be an object")
    result = {"type": kind, **clean_look(item, ELEMENT, where), "align": align, "inputs": {
        slot: clean_input(inputs.get(slot), f"{where}.{slot}") for slot in SLOTS[kind]}}
    if kind == "gamepad":
        result.update(clean(item, {"show_unused": (True, None, None)}, where))
        result["model"] = item.get("model", GAMEPADS[0])
        if result["model"] not in GAMEPADS:
            raise ValueError(f"{where}.model must be one of: {', '.join(GAMEPADS)}")
    return result


def clean_profile(data):
    if not isinstance(data, dict):
        raise ValueError("a profile must be an object")
    profile_id, name = data.get("id"), data.get("name")
    if not isinstance(profile_id, str) or not re.fullmatch(r"[a-z0-9-]{1,60}", profile_id):
        raise ValueError("a profile id may only have small letters, digits and dashes")
    if not isinstance(name, str) or not 0 < len(name.strip()) <= 60:
        raise ValueError("a profile needs a name of at most 60 characters")
    elements = data.get("elements", [])
    if not isinstance(elements, list) or len(elements) > 500:
        raise ValueError("elements must be a list of at most 500")
    return {"id": profile_id, "name": name.strip(),
            "canvas": clean(data.get("canvas", {}), CANVAS, "canvas"),
            "polling": clean(data.get("polling", {}), POLLING, "polling"),
            "look": clean_look(data.get("look", {}), LOOK, "look"),
            "elements": [clean_element(item, f"element {number}")
                         for number, item in enumerate(elements, 1)]}


def clean_range(given):
    """Check one calibrated axis. Without a center, the middle is used."""
    if not isinstance(given, dict):
        raise ValueError("a calibration must be an object")
    low, center, high = given.get("low", -1), given.get("center"), given.get("high", 1)
    points = [low, high] if center is None else [low, center, high]
    if any(type(p) not in (int, float) or not -1 <= p <= 1 for p in points):
        raise ValueError("calibration positions must be from -1 to 1")
    if any(b - a < 0.05 for a, b in zip(points, points[1:])):
        raise ValueError("lowest, center and highest must be in that order and further apart")
    return {"low": low, "center": center, "high": high}


def clean_config(data):
    """Check all settings; raise ValueError if something is wrong."""
    if not isinstance(data, dict):
        raise ValueError("the settings must be an object")
    port = data.get("port", DEFAULT_PORT)
    if type(port) is not int or not 1024 <= port <= 65535:
        raise ValueError("port must be a whole number from 1024 to 65535")
    profiles = data.get("profiles", [{"id": "default", "name": "Default"}])
    if not isinstance(profiles, list) or not profiles:
        raise ValueError("there must be at least one profile")
    profiles = [clean_profile(profile) for profile in profiles]
    if len({profile["id"] for profile in profiles}) != len(profiles):
        raise ValueError("two profiles have the same id")
    calibration = data.get("calibration", {})
    if not isinstance(calibration, dict) or not all(
            isinstance(axes, dict) for axes in calibration.values()):
        raise ValueError("calibration must be an object")
    return {"port": port, "profiles": profiles, "calibration": {
        device: {axis: clean_range(given) for axis, given in axes.items()}
        for device, axes in calibration.items()}}


def load_config():
    """This person's settings, or the starter layout until they change something."""
    for path in (CONFIG_PATH, STARTER_PATH):
        if path.exists():
            try:
                # utf-8-sig: Notepad may add a byte order mark
                return clean_config(json.loads(path.read_text(encoding="utf-8-sig")))
            except (ValueError, OSError) as error:
                sys.exit(f"Could not read {path}:\n{error}")
    return clean_config({})


def save_config(config):
    temporary = CONFIG_PATH.with_suffix(".tmp")
    temporary.write_text(json.dumps(config, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    os.replace(temporary, CONFIG_PATH)


# ---------------------------------------------------------------- changes made in the editor

def find_profile(config, profile_id):
    """The profile with this id. An empty id means the first profile."""
    for profile in config["profiles"]:
        if profile_id in ("", profile["id"]):
            return profile
    return None


def save_profile(config, data):
    new = clean_profile(data)
    old = find_profile(config, new["id"])
    if old is None:
        raise ValueError("this profile was deleted")
    config["profiles"][config["profiles"].index(old)] = new


def new_profile(config, data):
    """Add a profile, empty or copied from another, and return its id."""
    name = data.get("name")
    if not isinstance(name, str):
        raise ValueError("a profile needs a name")
    plain = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode().lower()
    base = re.sub(r"[^a-z0-9]+", "-", plain).strip("-")[:50].strip("-") or "profile"
    profile_id, number = base, 1
    while find_profile(config, profile_id):
        number += 1
        profile_id = f"{base}-{number}"
    source = find_profile(config, data["copy_from"]) if data.get("copy_from") else None
    config["profiles"].append(
        clean_profile({**copy.deepcopy(source or {}), "id": profile_id, "name": name}))
    return profile_id


def delete_profile(config, data):
    if len(config["profiles"]) == 1:
        raise ValueError("the last profile cannot be deleted")
    config["profiles"] = [p for p in config["profiles"] if p["id"] != data.get("id")]


def calibrate(config, data):
    """Store the range of one axis, or forget it when range is null."""
    device, axis = data.get("device"), data.get("axis")
    if not isinstance(device, str) or not isinstance(axis, str):
        raise ValueError("calibration needs a device and an axis")
    axes = config["calibration"].setdefault(device, {})
    if data.get("range") is None:
        axes.pop(axis, None)
    else:
        axes[axis] = clean_range(data["range"])


CHANGES = {"/profile/save": save_profile, "/profile/new": new_profile,
           "/profile/delete": delete_profile, "/calibrate": calibrate}


# ---------------------------------------------------------------- web server

HTML, SCRIPT = "text/html; charset=utf-8", "text/javascript; charset=utf-8"
PAGES = {"/": ("overlay.html", HTML), "/setup": ("setup.html", HTML),
         "/render.js": ("render.js", SCRIPT),
         "/shapes.js": ("shapes.js", SCRIPT), "/gamepads.js": ("gamepads.js", SCRIPT),
         "/setup.js": ("setup.js", SCRIPT)}


def used_inputs(devices, profile):
    """Only what the profile shows, so that nothing is sent for other movement."""
    used = {}
    for element in profile["elements"] if profile else ():
        for source in element["inputs"].values():
            if source and source["device"] in devices:
                used.setdefault(source["device"], set()).add(source["input"])
    result = {}
    for device_id, inputs in used.items():
        device = devices[device_id]
        result[device_id] = {
            "axes": {a: v for a, v in device["axes"].items() if f"axis:{a}" in inputs},
            "pressed": [n for n in device["pressed"] if f"button:{n}" in inputs],
            "hats": {h: v for h, v in device["hats"].items()
                     if any(i.split(":")[:2] == ["hat", h] for i in inputs)}}
    return result


def make_handler(state, port, save):
    change_lock = threading.Lock()
    own_hosts = {f"127.0.0.1:{port}", f"localhost:{port}"}

    class Handler(BaseHTTPRequestHandler):
        disable_nagle_algorithm = True

        def log_message(self, *args):
            pass

        def reply(self, status, body, kind="text/plain; charset=utf-8"):
            self.send_response(status)
            self.send_header("Content-Type", kind)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)

        def is_own_host(self):
            # Stops other web sites from reaching this server through your browser.
            if self.headers.get("Host") in own_hosts:
                return True
            self.reply(403, b"Forbidden")
            return False

        def do_GET(self):
            if not self.is_own_host():
                return
            address = urlsplit(self.path)
            path = address.path
            if path in PAGES:
                name, kind = PAGES[path]
                self.reply(200, (HERE / "web" / name).read_bytes(), kind)
            elif path == "/events":
                query = parse_qs(address.query)
                self.stream(query.get("profile", [""])[0], "editor" in query)
            else:
                self.reply(404, b"Not found")

        def do_POST(self):
            if not self.is_own_host():
                return
            origin = self.headers.get("Origin", "")
            if urlsplit(origin).netloc not in own_hosts:
                self.reply(403, b"Forbidden")
                return
            change = CHANGES.get(self.path)
            if change is None:
                self.reply(404, b"Not found")
                return
            try:
                length = int(self.headers.get("Content-Length", 0))
                if not 0 < length <= 2_000_000:
                    raise ValueError("unexpected size")
                data = json.loads(self.rfile.read(length))
                if not isinstance(data, dict):
                    raise ValueError("expected an object")
                with change_lock:
                    config = copy.deepcopy(state.config)
                    result = change(config, data)
                    save(config)
                    state.set_config(config)
            except (ValueError, OSError) as error:
                self.reply(400, str(error).encode())
                return
            self.reply(200, json.dumps(result).encode(), "application/json")

        def stream(self, profile_id, editor):
            """Send changes as they happen (server-sent events)."""
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream")
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            seen = seen_config = sent_at = 0
            sent = None
            try:
                while True:
                    with state.changed:
                        state.changed.wait_for(lambda: state.version != seen, HEARTBEAT)
                        seen = state.version
                        config = state.config
                        profile = find_profile(config, profile_id)
                        polling = profile["polling"] if profile else {"realtime": False, "rate": 1}
                        interval = 0 if editor or polling["realtime"] else 1 / polling["rate"]
                        state.set_viewer(self, interval)
                        devices = state.devices if editor else used_inputs(state.devices, profile)
                        message = {"devices": devices}
                        if seen_config != state.config_version:
                            seen_config = state.config_version
                            message["config"] = {
                                "first_start": not CONFIG_PATH.exists(),
                                "profile": profile, "calibration": config["calibration"],
                                "profiles": [{"id": p["id"], "name": p["name"]}
                                             for p in config["profiles"]]}
                        text = json.dumps(message)
                    now = time.monotonic()
                    if text != sent or now - sent_at >= HEARTBEAT:
                        self.wfile.write(f"data: {text}\n\n".encode())
                        sent, sent_at = text, now
                    time.sleep(max(interval, MIN_INTERVAL))
            except OSError:
                pass  # the page was closed
            finally:
                state.set_viewer(self, None)

    return Handler


class Server(ThreadingHTTPServer):
    daemon_threads = True
    # On Windows, address reuse would let two copies share the port silently.
    allow_reuse_address = os.name != "nt"

    def handle_error(self, request, client_address):
        if not isinstance(sys.exc_info()[1], OSError):
            super().handle_error(request, client_address)


def main():
    parser = argparse.ArgumentParser(description="Live controller overlay for OBS.")
    parser.add_argument("--demo", action="store_true",
                        help="use made-up controllers; changes are not saved")
    args = parser.parse_args()

    config = load_config()
    state = State(config)
    port = config["port"]
    save = (lambda config: None) if args.demo else save_config
    try:
        server = Server(("127.0.0.1", port), make_handler(state, port, save))
    except OSError as error:
        sys.exit(f"Could not use port {port} ({error}).\nIs Stick Overlay already "
                 "running? If not, change \"port\" in config.json.")
    threading.Thread(target=server.serve_forever, daemon=True).start()

    print(f"Set up your overlay:  http://127.0.0.1:{port}/setup")
    for profile in config["profiles"]:
        print(f"OBS, {profile['name']}:  http://127.0.0.1:{port}/?profile={profile['id']}")
    print("Leave this window open while you stream. Close it to stop.\n", flush=True)
    if not args.demo and not CONFIG_PATH.exists():
        print("First start: opening the setup page in your browser.", flush=True)
        webbrowser.open(f"http://127.0.0.1:{port}/setup")
    if args.demo:
        from readers.demo import run
    else:
        run = choose_reader()
    try:
        run(state)
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
