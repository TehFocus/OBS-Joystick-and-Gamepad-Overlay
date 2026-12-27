"""Reads controllers on Linux through /dev/input/js*.

Several programs can read these files at once, whichever window has focus.
"""
import array
import fcntl
import glob
import os
import select
import struct
import time

from . import normalise

EVENT = struct.Struct("IhBB")  # time, value, type, number
TYPE_BUTTON, TYPE_AXIS, TYPE_INITIAL = 0x01, 0x02, 0x80
JSIOCGAXES, JSIOCGBUTTONS = 0x80016A11, 0x80016A12
JSIOCGNAME_128, JSIOCGAXMAP = 0x80806A13, 0x80406A32
HAT_FIRST, HAT_LAST = 0x10, 0x17
AXIS_NAMES = {0: "X", 1: "Y", 2: "Z", 3: "RX", 4: "RY", 5: "RZ", 6: "THROTTLE",
              7: "RUDDER", 8: "WHEEL", 9: "GAS", 10: "BRAKE"}


def ask(file, request, size):
    data = array.array("B", bytes(size))
    fcntl.ioctl(file, request, data, True)
    return data.tobytes()


def usb_id(path):
    folder = f"/sys/class/input/{os.path.basename(path)}/device/id/"
    try:
        parts = []
        for name in ("vendor", "product"):
            with open(folder + name) as file:
                parts.append(file.read().strip())
        return ":".join(parts)
    except OSError:
        return "unknown"


class Joystick:
    def __init__(self, path, state):
        self.path, self.state = path, state
        self.file = os.open(path, os.O_RDONLY | os.O_NONBLOCK)
        try:
            axis_count = ask(self.file, JSIOCGAXES, 1)[0]
            button_count = ask(self.file, JSIOCGBUTTONS, 1)[0]
            name = ask(self.file, JSIOCGNAME_128, 128).split(b"\0")[0].decode(errors="replace")
            codes = ask(self.file, JSIOCGAXMAP, 64)[:axis_count]
        except OSError:
            os.close(self.file)
            raise
        self.axes, self.hat_parts, self.hats = {}, {}, {}
        for index, code in enumerate(codes):
            if HAT_FIRST <= code <= HAT_LAST:
                hat = (code - HAT_FIRST) // 2 + 1
                self.hat_parts[index] = (hat, (code - HAT_FIRST) % 2)
                self.hats[hat] = [0, 0]
            else:
                self.axes[index] = AXIS_NAMES.get(code, f"AXIS{index + 1}")
        self.pressed = set()
        self.id = state.connect(usb_id(path), name or "Controller", self.axes.values(),
                                button_count, self.hats)

    def read(self):
        data = os.read(self.file, EVENT.size * 64)
        if not data:
            raise OSError("controller removed")
        axes = {}
        for _, value, kind, number in EVENT.iter_unpack(data[:len(data) // 8 * 8]):
            kind &= ~TYPE_INITIAL
            if kind == TYPE_BUTTON:
                (self.pressed.add if value else self.pressed.discard)(number + 1)
            elif kind == TYPE_AXIS and number in self.axes:
                axes[self.axes[number]] = normalise(value, -32767, 32767)
            elif kind == TYPE_AXIS and number in self.hat_parts:
                hat, part = self.hat_parts[number]
                direction = (value > 0) - (value < 0)
                self.hats[hat][part] = -direction if part else direction  # Linux: down is +
        self.state.update(self.id, axes, self.pressed,
                          {hat: list(value) for hat, value in self.hats.items()})

    def close(self):
        os.close(self.file)
        self.state.disconnect(self.id)


def run(state):
    joysticks, failed, next_scan = {}, set(), 0.0
    while True:
        if time.monotonic() >= next_scan:
            next_scan = time.monotonic() + 2
            paths = set(glob.glob("/dev/input/js*"))
            failed &= paths
            known = {joystick.path for joystick in joysticks.values()}
            for path in sorted(paths - known):
                try:
                    joystick = Joystick(path, state)
                    joysticks[joystick.file] = joystick
                except OSError as error:
                    if path not in failed:
                        print(f"Could not open {path}: {error.strerror}", flush=True)
                    failed.add(path)
        if not joysticks:
            time.sleep(0.5)
            continue
        for file in select.select(list(joysticks), [], [], 0.5)[0]:
            try:
                joysticks[file].read()
            except BlockingIOError:
                pass
            except OSError:
                joysticks.pop(file).close()
        time.sleep(state.interval)  # Linux keeps the events, or resends the state if too many
