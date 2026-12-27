"""Shared controller state, and the choice of reader for this computer.

Each reader reports, per controller:
  axes     name -> -1..1, or None until the controller has reported it
  buttons  count, and the set of pressed button numbers (first button is 1)
  hats     number -> [x, y], where up is +1 and right is +1
"""
import sys
import threading

IDLE_INTERVAL = 0.25  # seconds between readings while no page is open


def normalise(raw, low, high):
    """Scale a raw axis value to -1..1."""
    if high <= low:
        return 0.0
    return round(max(-1.0, min(1.0, 2.0 * (raw - low) / (high - low) - 1.0)), 4)


def unique(name, used):
    """Return name, or name with a number when it is already in used."""
    result, number = name, 1
    while result in used:
        number += 1
        result = f"{name}#{number}"
    return result


class State:
    """Latest controller values and settings, shared with the web pages."""

    def __init__(self, config):
        self.changed = threading.Condition()
        self.config = config
        self.config_version = 1
        self.version = 1
        self.devices = {}
        self.viewers = {}  # open page -> seconds between its updates, 0 for real time
        self.interval = IDLE_INTERVAL  # what the reader should keep to

    def _touch(self):
        self.version += 1
        self.changed.notify_all()

    def connect(self, base_id, name, axes, button_count, hats):
        """Add a controller and return its id. Same models get #2, #3 and so on."""
        with self.changed:
            device_id = unique(base_id, self.devices)
            self.devices[device_id] = {
                "name": name, "axes": dict.fromkeys(axes), "button_count": button_count,
                "pressed": [], "hats": {str(h): [0, 0] for h in hats}}
            self._touch()
        print(f"Connected: {name} ({device_id}): {len(axes)} axes, "
              f"{button_count} buttons, {len(hats)} D-pads", flush=True)
        return device_id

    def disconnect(self, device_id):
        with self.changed:
            device = self.devices.pop(device_id, None)
            self._touch()
        if device:
            print(f"Disconnected: {device['name']} ({device_id})", flush=True)

    def update(self, device_id, axes=None, pressed=None, hats=None):
        with self.changed:
            device = self.devices.get(device_id)
            if device is None:
                return
            new = {"axes": {**device["axes"], **(axes or {})},
                   "pressed": device["pressed"] if pressed is None else sorted(pressed),
                   "hats": {**device["hats"], **{str(k): v for k, v in (hats or {}).items()}}}
            if any(device[key] != value for key, value in new.items()):
                device.update(new)
                self._touch()

    def set_viewer(self, viewer, interval):
        """Note how often an open page needs new values, or None once it closes."""
        with self.changed:
            if interval is None:
                self.viewers.pop(viewer, None)
            else:
                self.viewers[viewer] = interval
            self.interval = min(self.viewers.values(), default=IDLE_INTERVAL)

    def set_config(self, config):
        with self.changed:
            self.config = config
            self.config_version += 1
            self._touch()


def choose_reader():
    if sys.platform == "win32":
        from .windows import run
    elif sys.platform.startswith("linux"):
        from .linux import run
    else:
        from .sdl import run
    return run
