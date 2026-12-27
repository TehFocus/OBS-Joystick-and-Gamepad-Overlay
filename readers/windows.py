"""Reads controllers on Windows, using only what Windows and Python include.

Raw Input only listens. It never takes a controller away from the game, and
RIDEV_INPUTSINK keeps reports coming while another window has focus. Xbox-style
controllers are read through XInput instead, because Raw Input merges their two
triggers into one axis.
"""
import ctypes
import re
import time
from ctypes import wintypes as w

from . import normalise, steam

# HID (usage page, usage) -> axis name
AXIS_NAMES = {
    (1, 0x30): "X", (1, 0x31): "Y", (1, 0x32): "Z",
    (1, 0x33): "RX", (1, 0x34): "RY", (1, 0x35): "RZ",
    (1, 0x36): "SLIDER", (1, 0x37): "DIAL", (1, 0x38): "WHEEL",
    (2, 0xBA): "RUDDER", (2, 0xBB): "THROTTLE",
    (2, 0xC4): "ACCELERATOR", (2, 0xC5): "BRAKE", (2, 0xC6): "CLUTCH", (2, 0xC8): "STEERING",
}
HAT_SWITCH = (1, 0x39)
# Pages whose other values and switches are worth showing too, for unusual devices
SIMULATION_PAGE, GAME_PAGE = 2, 5
EXTRA_PAGES = {SIMULATION_PAGE: "SIM", GAME_PAGE: "GAME"}
BUTTON_PAGE = 9
# Eight directions, clockwise from up
HAT_DIRECTIONS = ((0, 1), (1, 1), (1, 0), (1, -1), (0, -1), (-1, -1), (-1, 0), (-1, 1))

user32 = ctypes.WinDLL("user32", use_last_error=True)
kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
hid = ctypes.WinDLL("hid")

WM_INPUT_DEVICE_CHANGE, WM_INPUT, WM_TIMER = 0x00FE, 0x00FF, 0x0113
GIDC_ARRIVAL, GIDC_REMOVAL = 1, 2
RIDEV_PAGEONLY, RIDEV_INPUTSINK, RIDEV_DEVNOTIFY = 0x0020, 0x0100, 0x2000
RID_INPUT = 0x10000003
RIDI_PREPARSEDDATA, RIDI_DEVICENAME, RIDI_DEVICEINFO = 0x20000005, 0x20000007, 0x2000000B
RIM_TYPEHID = 2
HWND_MESSAGE = -3
HIDP_INPUT = 0
HIDP_STATUS_SUCCESS = 0x00110000
UINT_ERROR = 0xFFFFFFFF
JOYSTICK_USAGES = (4, 5, 8)  # joystick, gamepad, multi-axis controller
# What to listen to: (usage page, usage). Usage 0 stands for the whole page. Some
# pedals, wheels, yokes and throttles are on the simulation or the game page.
WANTED = [(1, usage) for usage in JOYSTICK_USAGES]
ALSO_WANTED = [(page, 0) for page in EXTRA_PAGES] + [steam.CHANNEL]

LRESULT = ctypes.c_ssize_t
WNDPROC = ctypes.WINFUNCTYPE(LRESULT, w.HWND, w.UINT, w.WPARAM, w.LPARAM)


class WNDCLASSW(ctypes.Structure):
    _fields_ = [("style", w.UINT), ("lpfnWndProc", WNDPROC), ("cbClsExtra", ctypes.c_int),
                ("cbWndExtra", ctypes.c_int), ("hInstance", w.HINSTANCE), ("hIcon", w.HICON),
                ("hCursor", w.HANDLE), ("hbrBackground", w.HBRUSH),
                ("lpszMenuName", w.LPCWSTR), ("lpszClassName", w.LPCWSTR)]


class RAWINPUTDEVICE(ctypes.Structure):
    _fields_ = [("usUsagePage", w.USHORT), ("usUsage", w.USHORT),
                ("dwFlags", w.DWORD), ("hwndTarget", w.HWND)]


class RAWINPUTDEVICELIST(ctypes.Structure):
    _fields_ = [("hDevice", w.HANDLE), ("dwType", w.DWORD)]


class RAWINPUTHEADER(ctypes.Structure):
    _fields_ = [("dwType", w.DWORD), ("dwSize", w.DWORD),
                ("hDevice", w.HANDLE), ("wParam", w.WPARAM)]


class DEVICE_INFO(ctypes.Structure):  # RID_DEVICE_INFO, HID part of the union
    _fields_ = [("cbSize", w.DWORD), ("dwType", w.DWORD),
                ("dwVendorId", w.DWORD), ("dwProductId", w.DWORD), ("dwVersionNumber", w.DWORD),
                ("usUsagePage", w.USHORT), ("usUsage", w.USHORT), ("unused", w.DWORD * 2)]


class HIDP_CAPS(ctypes.Structure):
    _fields_ = [("Usage", w.USHORT), ("UsagePage", w.USHORT),
                ("InputReportByteLength", w.USHORT), ("OutputReportByteLength", w.USHORT),
                ("FeatureReportByteLength", w.USHORT), ("Reserved", w.USHORT * 17),
                ("NumberLinkCollectionNodes", w.USHORT), ("NumberInputButtonCaps", w.USHORT),
                ("NumberInputValueCaps", w.USHORT), ("NumberInputDataIndices", w.USHORT),
                ("OutputAndFeature", w.USHORT * 6)]


class HIDP_VALUE_CAPS(ctypes.Structure):
    # HIDP_BUTTON_CAPS has the same size, and the same place for every field used here.
    _fields_ = [("UsagePage", w.USHORT), ("ReportID", ctypes.c_ubyte), ("IsAlias", ctypes.c_ubyte),
                ("BitField", w.USHORT), ("LinkCollection", w.USHORT), ("LinkUsage", w.USHORT),
                ("LinkUsagePage", w.USHORT), ("IsRange", ctypes.c_ubyte),
                ("IsStringRange", ctypes.c_ubyte), ("IsDesignatorRange", ctypes.c_ubyte),
                ("IsAbsolute", ctypes.c_ubyte), ("HasNull", ctypes.c_ubyte),
                ("Reserved", ctypes.c_ubyte), ("BitSize", w.USHORT), ("ReportCount", w.USHORT),
                ("Reserved2", w.USHORT * 5), ("UnitsExp", w.ULONG), ("Units", w.ULONG),
                ("LogicalMin", w.LONG), ("LogicalMax", w.LONG), ("PhysicalMin", w.LONG),
                ("PhysicalMax", w.LONG), ("UsageMin", w.USHORT), ("UsageMax", w.USHORT),
                ("StringMin", w.USHORT), ("StringMax", w.USHORT), ("DesignatorMin", w.USHORT),
                ("DesignatorMax", w.USHORT), ("DataIndexMin", w.USHORT), ("DataIndexMax", w.USHORT)]


class HIDP_DATA(ctypes.Structure):
    _fields_ = [("DataIndex", w.USHORT), ("Reserved", w.USHORT), ("RawValue", w.ULONG)]


class XINPUT_STATE(ctypes.Structure):
    _fields_ = [("dwPacketNumber", w.DWORD), ("wButtons", w.WORD),
                ("bLeftTrigger", ctypes.c_ubyte), ("bRightTrigger", ctypes.c_ubyte),
                ("sThumbLX", ctypes.c_short), ("sThumbLY", ctypes.c_short),
                ("sThumbRX", ctypes.c_short), ("sThumbRY", ctypes.c_short)]


def declare(function, result, *arguments):
    function.restype, function.argtypes = result, arguments


P = ctypes.POINTER
declare(kernel32.GetModuleHandleW, w.HMODULE, w.LPCWSTR)
declare(kernel32.CreateFileW, w.HANDLE, w.LPCWSTR, w.DWORD, w.DWORD, ctypes.c_void_p,
        w.DWORD, w.DWORD, w.HANDLE)
declare(kernel32.CloseHandle, w.BOOL, w.HANDLE)
declare(user32.RegisterClassW, w.ATOM, P(WNDCLASSW))
declare(user32.CreateWindowExW, w.HWND, w.DWORD, w.LPCWSTR, w.LPCWSTR, w.DWORD, ctypes.c_int,
        ctypes.c_int, ctypes.c_int, ctypes.c_int, w.HWND, w.HMENU, w.HINSTANCE, w.LPVOID)
declare(user32.DefWindowProcW, LRESULT, w.HWND, w.UINT, w.WPARAM, w.LPARAM)
declare(user32.GetMessageW, ctypes.c_int, P(w.MSG), w.HWND, w.UINT, w.UINT)
declare(user32.DispatchMessageW, LRESULT, P(w.MSG))
declare(user32.SetTimer, ctypes.c_size_t, w.HWND, ctypes.c_size_t, w.UINT, w.LPVOID)
declare(user32.RegisterRawInputDevices, w.BOOL, P(RAWINPUTDEVICE), w.UINT, w.UINT)
declare(user32.GetRawInputDeviceList, w.UINT, P(RAWINPUTDEVICELIST), P(w.UINT), w.UINT)
declare(user32.GetRawInputDeviceInfoW, w.UINT, w.HANDLE, w.UINT, w.LPVOID, P(w.UINT))
declare(user32.GetRawInputData, w.UINT, w.HANDLE, w.UINT, w.LPVOID, P(w.UINT), w.UINT)
declare(hid.HidP_GetCaps, w.LONG, w.LPVOID, P(HIDP_CAPS))
declare(hid.HidP_GetValueCaps, w.LONG, ctypes.c_int, P(HIDP_VALUE_CAPS), P(w.USHORT), w.LPVOID)
declare(hid.HidP_GetButtonCaps, w.LONG, ctypes.c_int, P(HIDP_VALUE_CAPS), P(w.USHORT), w.LPVOID)
declare(hid.HidP_GetData, w.LONG, ctypes.c_int, P(HIDP_DATA), P(w.ULONG), w.LPVOID,
        ctypes.c_char_p, w.ULONG)
declare(hid.HidD_GetProductString, ctypes.c_ubyte, w.HANDLE, w.LPVOID, w.ULONG)


def device_info(handle):
    info = DEVICE_INFO(cbSize=ctypes.sizeof(DEVICE_INFO))
    size = w.UINT(ctypes.sizeof(info))
    result = user32.GetRawInputDeviceInfoW(handle, RIDI_DEVICEINFO, ctypes.byref(info),
                                           ctypes.byref(size))
    return None if result in (0, UINT_ERROR) else info


def is_joystick(info):
    return info is not None and info.dwType == RIM_TYPEHID and (
        info.usUsagePage in EXTRA_PAGES
        or info.usUsagePage == 1 and info.usUsage in JOYSTICK_USAGES)


def is_steam_controller(info):
    return info is not None and info.dwType == RIM_TYPEHID and steam.is_steam_controller(
        info.dwVendorId, info.dwProductId, info.usUsagePage, info.usUsage)


def device_path(handle):
    size = w.UINT(0)
    user32.GetRawInputDeviceInfoW(handle, RIDI_DEVICENAME, None, ctypes.byref(size))
    text = ctypes.create_unicode_buffer(size.value + 1)
    result = user32.GetRawInputDeviceInfoW(handle, RIDI_DEVICENAME, text, ctypes.byref(size))
    return "" if result == UINT_ERROR else text.value


def product_name(path):
    # Opened without read or write access, so this never blocks another program.
    file = kernel32.CreateFileW(path, 0, 3, None, 3, 0, None)
    if file in (None, w.HANDLE(-1).value):
        return ""
    try:
        text = ctypes.create_unicode_buffer(127)
        ok = hid.HidD_GetProductString(file, text, ctypes.sizeof(text))
        return text.value.strip() if ok else ""
    finally:
        kernel32.CloseHandle(file)


def capabilities(function, count, layout):
    """Every (usage page, usage, data index, details) that a controller reports."""
    count = w.USHORT(count)
    found = (HIDP_VALUE_CAPS * max(1, count.value))()
    if count.value:
        function(HIDP_INPUT, found, ctypes.byref(count), layout)
    result = []
    for cap in found[:count.value]:
        if cap.IsAlias:
            continue
        last = cap.UsageMax if cap.IsRange else cap.UsageMin
        for offset, usage in enumerate(range(cap.UsageMin, last + 1)):
            result.append((cap.UsagePage, usage, cap.DataIndexMin + offset, cap))
    return sorted(result, key=lambda item: item[2])


class Joystick:
    def __init__(self, handle):
        size = w.UINT(0)
        user32.GetRawInputDeviceInfoW(handle, RIDI_PREPARSEDDATA, None, ctypes.byref(size))
        self.layout = ctypes.create_string_buffer(size.value)
        user32.GetRawInputDeviceInfoW(handle, RIDI_PREPARSEDDATA, self.layout, ctypes.byref(size))
        caps = HIDP_CAPS()
        if hid.HidP_GetCaps(self.layout, ctypes.byref(caps)) != HIDP_STATUS_SUCCESS:
            raise OSError("Windows could not describe this controller")
        self.data = (HIDP_DATA * max(1, caps.NumberInputDataIndices))()
        self.id = None
        self.pressed = set()
        self.axes = {}     # data index -> (axis name, low, high, bits)
        self.hats = {}     # data index -> (hat number, low, high, bits)
        self.buttons = {}  # data index -> (button number, report id)

        names = {}
        for page, usage, index, cap in capabilities(
                hid.HidP_GetValueCaps, caps.NumberInputValueCaps, self.layout):
            low, high = cap.LogicalMin, cap.LogicalMax
            if low >= 0 and high < low:
                high &= (1 << cap.BitSize) - 1  # some devices write 65535 as -1
            if (page, usage) == HAT_SWITCH:
                self.hats[index] = (len(self.hats) + 1, low, high, cap.BitSize)
                continue
            name = AXIS_NAMES.get((page, usage))
            if name is None and page in EXTRA_PAGES:
                name = f"{EXTRA_PAGES[page]} {usage:X}"
            if name:
                names[name] = names.get(name, 0) + 1
                if names[name] > 1:
                    name += str(names[name])  # SLIDER, SLIDER2
                self.axes[index] = (name, low, high, cap.BitSize)
        switches = capabilities(hid.HidP_GetButtonCaps, caps.NumberInputButtonCaps, self.layout)
        # Ordinary buttons first, so that they keep the numbers that games show.
        for wanted in ((BUTTON_PAGE,), tuple(EXTRA_PAGES)):
            for page, _, index, cap in switches:
                if page in wanted:
                    self.buttons[index] = (len(self.buttons) + 1, cap.ReportID)
        if not (self.axes or self.hats or self.buttons):
            raise OSError("it has no axes, buttons or D-pads")

    @staticmethod
    def kind(report):
        return report[:1]

    def decode(self, report):
        """Return (axes, pressed buttons, hats) after one report, or None."""
        count = w.ULONG(len(self.data))
        status = hid.HidP_GetData(HIDP_INPUT, self.data, ctypes.byref(count), self.layout,
                                  report, len(report))
        if status != HIDP_STATUS_SUCCESS:
            return None
        axes, hats, down = {}, {}, set()
        for item in self.data[:count.value]:
            index = item.DataIndex
            if index in self.buttons:
                down.add(self.buttons[index][0])
            elif index in self.axes:
                name, low, high, bits = self.axes[index]
                axes[name] = normalise(signed(item.RawValue, low, bits), low, high)
            elif index in self.hats:
                number, low, high, bits = self.hats[index]
                position = signed(item.RawValue, low, bits) - low
                steps = high - low + 1
                pointing = 0 <= position < steps and steps in (4, 8)
                hats[number] = list(HAT_DIRECTIONS[position * 8 // steps]) if pointing else [0, 0]
        # A report only speaks for its own buttons; a controller can have several kinds.
        covered = {number for number, report_id in self.buttons.values() if report_id == report[0]}
        self.pressed = (self.pressed - covered) | down
        return axes, self.pressed, hats


def signed(raw, low, bits):
    raw &= (1 << bits) - 1
    return raw - (1 << bits) if low < 0 and raw >> (bits - 1) else raw


class XboxControllers:
    """Polls the four XInput slots."""

    AXES = ("LEFT X", "LEFT Y", "RIGHT X", "RIGHT Y", "LEFT TRIGGER", "RIGHT TRIGGER")
    # A, B, X, Y, LB, RB, View, Menu, left stick, right stick
    BUTTONS = (0x1000, 0x2000, 0x4000, 0x8000, 0x0100, 0x0200, 0x0020, 0x0010, 0x0040, 0x0080)

    def __init__(self, state):
        self.state = state
        self.ids = [None] * 4
        self.next_search = 0.0
        self.get_state = None
        for library in ("xinput1_4", "xinput9_1_0"):
            try:
                self.get_state = ctypes.WinDLL(library).XInputGetState
            except (OSError, AttributeError):
                continue
            declare(self.get_state, w.DWORD, w.DWORD, P(XINPUT_STATE))
            break

    def poll(self):
        if self.get_state is None:
            return
        now = time.monotonic()
        look_for_new = now >= self.next_search  # asking an empty slot is slow
        if look_for_new:
            self.next_search = now + 2
        for slot, device_id in enumerate(self.ids):
            if device_id is None and not look_for_new:
                continue
            pad = XINPUT_STATE()
            if self.get_state(slot, ctypes.byref(pad)) != 0:
                if device_id is not None:
                    self.state.disconnect(device_id)
                    self.ids[slot] = None
                continue
            if device_id is None:
                device_id = self.ids[slot] = self.state.connect(
                    "xbox", f"Xbox controller {slot + 1}", self.AXES, len(self.BUTTONS), (1,))
            thumbs = (pad.sThumbLX, pad.sThumbLY, pad.sThumbRX, pad.sThumbRY)
            values = [normalise(v, -32767, 32767) for v in thumbs]
            values += [normalise(v, 0, 255) for v in (pad.bLeftTrigger, pad.bRightTrigger)]
            down = pad.wButtons
            self.state.update(
                device_id, dict(zip(self.AXES, values)),
                {i + 1 for i, bit in enumerate(self.BUTTONS) if down & bit},
                {1: [bool(down & 8) - bool(down & 4), bool(down & 1) - bool(down & 2)]})


class Reader:
    def __init__(self, state):
        self.state = state
        self.joysticks = {}  # raw input handle -> Joystick or Steam Controller
        self.xbox = XboxControllers(state)
        self.waiting = {}    # (handle, kind of report) -> newest report not decoded yet
        self.decoded_at = 0.0
        self.header_size = ctypes.sizeof(RAWINPUTHEADER)

    def scan(self):
        """Match the known joysticks to what is plugged in now."""
        count = w.UINT(0)
        size = ctypes.sizeof(RAWINPUTDEVICELIST)
        user32.GetRawInputDeviceList(None, ctypes.byref(count), size)
        listed = (RAWINPUTDEVICELIST * (count.value + 8))()
        count.value = len(listed)
        total = user32.GetRawInputDeviceList(listed, ctypes.byref(count), size)
        if total == UINT_ERROR:
            return
        present = []
        for entry in listed[:total]:
            info = device_info(entry.hDevice) if entry.dwType == RIM_TYPEHID else None
            if is_joystick(info) or is_steam_controller(info):
                path = device_path(entry.hDevice)
                if "IG_" in path.upper() and self.xbox.get_state:
                    continue  # XInput reads this one
                present.append((path, entry.hDevice, info))

        handles = {handle for _, handle, _ in present}
        for handle in [h for h in self.joysticks if h not in handles]:
            joystick = self.joysticks.pop(handle)
            if joystick.id:
                self.state.disconnect(joystick.id)

        for path, handle, info in sorted(present, key=lambda item: item[0]):
            if handle in self.joysticks:
                continue
            if is_steam_controller(info):
                # A wireless receiver is there without its controller, so this one
                # only appears in the editor once it sends something.
                self.joysticks[handle] = steam.steam_controller(info.dwProductId)
                continue
            usb_id = f"{info.dwVendorId:04x}:{info.dwProductId:04x}"
            name = re.sub(r"\s+", " ", product_name(path)) or f"Controller {usb_id}"
            try:
                joystick = Joystick(handle)
            except OSError as error:
                print(f"Skipped: {name} ({usb_id}): {error}", flush=True)
                continue
            joystick.id = self.state.connect(
                usb_id, name, [axis[0] for axis in joystick.axes.values()],
                len(joystick.buttons), [hat[0] for hat in joystick.hats.values()])
            self.joysticks[handle] = joystick

    def read(self, handle):
        size = w.UINT(0)
        user32.GetRawInputData(handle, RID_INPUT, None, ctypes.byref(size), self.header_size)
        buffer = ctypes.create_string_buffer(size.value)
        got = user32.GetRawInputData(handle, RID_INPUT, buffer, ctypes.byref(size),
                                     self.header_size)
        if got == UINT_ERROR or got < self.header_size + 8:
            return
        header = RAWINPUTHEADER.from_buffer(buffer)
        joystick = self.joysticks.get(header.hDevice)
        if header.dwType != RIM_TYPEHID or joystick is None:
            return
        start = self.header_size
        length = int.from_bytes(buffer.raw[start:start + 4], "little")
        reports = int.from_bytes(buffer.raw[start + 4:start + 8], "little")
        for i in range(reports):
            begin = start + 8 + i * length
            report = buffer.raw[begin:begin + length]
            self.waiting[header.hDevice, joystick.kind(report)] = report
        self.decode_waiting()

    def decode_waiting(self):
        """Decode the newest reports, no more often than the open pages need."""
        now = time.monotonic()
        if now - self.decoded_at < self.state.interval:
            return False
        self.decoded_at = now
        for (handle, _), report in self.waiting.items():
            joystick = self.joysticks.get(handle)
            decoded = joystick and joystick.decode(report)
            if decoded == steam.SWITCHED_OFF:
                if joystick.id:
                    self.state.disconnect(joystick.id)
                    joystick.id = None
            elif decoded:
                if joystick.id is None:
                    joystick.id = self.state.connect(joystick.base_id, joystick.name, joystick.AXES,
                                                     len(joystick.BUTTONS), (1,))
                self.state.update(joystick.id, *decoded)
        self.waiting.clear()
        return True

    def on_message(self, window, message, wparam, lparam):
        try:
            if message == WM_INPUT:
                self.read(lparam)
            elif message == WM_INPUT_DEVICE_CHANGE:
                self.scan()
            elif message == WM_TIMER:
                if self.decode_waiting():
                    self.xbox.poll()
        except Exception as error:  # an exception must not cross into Windows
            print(f"Input error: {error!r}", flush=True)
        return user32.DefWindowProcW(window, message, wparam, lparam)


def listen(window, wanted):
    """Ask Windows to send the reports of these kinds of device to our window."""
    flags = RIDEV_INPUTSINK | RIDEV_DEVNOTIFY
    kinds = (RAWINPUTDEVICE * len(wanted))(
        *[(page, usage, flags if usage else flags | RIDEV_PAGEONLY, window) for page, usage in wanted])
    return user32.RegisterRawInputDevices(kinds, len(kinds), ctypes.sizeof(RAWINPUTDEVICE))


def run(state):
    """Read controllers until the program ends."""
    reader = Reader(state)
    procedure = WNDPROC(reader.on_message)  # kept alive by this local name
    instance = kernel32.GetModuleHandleW(None)
    window_class = WNDCLASSW(lpfnWndProc=procedure, hInstance=instance,
                             lpszClassName="StickOverlayInput")
    if not user32.RegisterClassW(ctypes.byref(window_class)):
        raise ctypes.WinError(ctypes.get_last_error())
    window = user32.CreateWindowExW(0, "StickOverlayInput", None, 0, 0, 0, 0, 0,
                                    HWND_MESSAGE, None, instance, None)
    if not window:
        raise ctypes.WinError(ctypes.get_last_error())
    if not listen(window, WANTED):
        raise ctypes.WinError(ctypes.get_last_error())
    for kind in ALSO_WANTED:  # one by one, so that a refusal costs only that kind
        if not listen(window, [kind]):
            print(f"Windows refused to listen to devices of kind {kind[0]:X}:{kind[1]:X}", flush=True)
    reader.scan()
    user32.SetTimer(window, 1, 10, None)  # also lets Ctrl+C through
    message = w.MSG()
    while user32.GetMessageW(ctypes.byref(message), None, 0, 0) > 0:
        user32.DispatchMessageW(ctypes.byref(message))
