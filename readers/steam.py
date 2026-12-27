"""Understands Steam Controllers, which do not describe themselves as controllers.

To Windows a Steam Controller is a keyboard and mouse, plus a channel that only
Valve documents. This file decodes the reports on that channel and never sends
anything, so Steam and the controller's own mouse mode keep working as before.
The layouts are the ones in SDL (steam/controller_structs.h) and Linux (hid-steam.c).
"""
import struct

from . import normalise

VENDOR = 0x28DE
CHANNEL = (0xFF00, 1)  # HID usage page and usage that carry the reports
MODEL_2015 = {0x1102, 0x1142}                  # cable, wireless receiver
MODEL_2026 = {0x1302, 0x1303, 0x1304, 0x1305}  # cable, Bluetooth, wireless pucks

SWITCHED_OFF = "switched off"

STICK_AND_TRIGGERS = ("LEFT X", "LEFT Y", "LEFT TRIGGER", "RIGHT TRIGGER")
PADS = ("LEFT PAD X", "LEFT PAD Y", "RIGHT PAD X", "RIGHT PAD Y")


def is_steam_controller(vendor, product, page, usage):
    return (vendor == VENDOR and product in MODEL_2015 | MODEL_2026
            and (page, usage) == CHANNEL)


def stick(value):
    return normalise(value, -32767, 32767)


def pressed(bits, buttons):
    return {number for number, bit in enumerate(buttons, 1) if bits >> bit & 1}


def dpad(bits, up, down, left, right):
    return {1: [(bits >> right & 1) - (bits >> left & 1), (bits >> up & 1) - (bits >> down & 1)]}


class SteamController2026:
    base_id = "steam-controller"  # the same by cable, puck and Bluetooth
    name = "Steam Controller"
    AXES = ("RIGHT X", "RIGHT Y") + STICK_AND_TRIGGERS + PADS
    # The first ten are in the order of an Xbox controller: A, B, X, Y, L1, R1, View,
    # Menu, left stick, right stick. Then Steam, quick access, L4, R4, L5, R5,
    # left pad, right pad, left trigger and right trigger pressed all the way.
    BUTTONS = (0, 1, 2, 3, 19, 9, 14, 6, 15, 5, 16, 4, 17, 7, 18, 8, 26, 22, 27, 23)

    def __init__(self):
        self.id = None  # set once the controller is switched on

    @staticmethod
    def kind(report):
        return report[:1]

    def decode(self, report):
        """Return (axes, pressed buttons, hats), SWITCHED_OFF, or None for other reports."""
        kind = report[0]
        if kind in (0x46, 0x79):
            return SWITCHED_OFF if report[1:2] == b"\x01" else None
        if kind not in (0x42, 0x45, 0x47) or len(report) < 32:
            return None
        bits, *values = struct.unpack_from("<I6h", report, 2)
        left_trigger, right_trigger, left_x, left_y, right_x, right_y = values
        # Report 0x47 has a time stamp in front of the pads
        pads = struct.unpack_from("<2h2x2h", report, 20 if kind == 0x47 else 18)
        axes = dict(zip(PADS, map(stick, pads)))
        axes.update({
            "LEFT X": stick(left_x), "LEFT Y": stick(left_y),
            "RIGHT X": stick(right_x), "RIGHT Y": stick(right_y),
            "LEFT TRIGGER": normalise(left_trigger, 0, 32767),
            "RIGHT TRIGGER": normalise(right_trigger, 0, 32767)})
        return axes, pressed(bits, self.BUTTONS), dpad(bits, up=13, down=10, left=12, right=11)


class SteamController2015:
    base_id = "steam-controller-2015"
    name = "Steam Controller (2015)"
    AXES = STICK_AND_TRIGGERS + PADS
    # A, B, X, Y, left bumper, right bumper, back, start, stick, Steam, left grip,
    # right grip, left pad, right pad, left trigger and right trigger all the way.
    BUTTONS = (7, 5, 6, 4, 3, 2, 12, 14, 22, 13, 15, 16, 17, 18, 1, 0)

    def __init__(self):
        self.id = None
        self.stick = self.pad = (0, 0)

    @staticmethod
    def kind(report):
        return report[:4]  # all its reports share one number; the type comes later

    def decode(self, report):
        """Return (axes, pressed buttons, hats), SWITCHED_OFF, or None for other reports."""
        if report[:3] != b"\x00\x01\x00" or len(report) < 29:
            return None
        if report[3] == 3:
            return SWITCHED_OFF if report[5] == 1 else None
        if report[3] != 1:
            return None
        bits = int.from_bytes(report[9:12], "little")
        left_trigger, right_trigger = report[12], report[13]
        left_x, left_y, right_x, right_y = struct.unpack_from("<4h", report, 17)
        # The stick and the left pad share two values, and take turns when both are used.
        touching, both = bits >> 19 & 1, bits >> 23 & 1
        if touching:
            self.pad = (left_x, left_y)
            self.stick = self.stick if both else (0, 0)
        else:
            self.stick = (left_x, left_y)
            self.pad = self.pad if both else (0, 0)
        axes = dict(zip(PADS, map(stick, (*self.pad, right_x, right_y))))
        axes.update({
            "LEFT X": stick(self.stick[0]), "LEFT Y": stick(self.stick[1]),
            "LEFT TRIGGER": normalise(left_trigger, 0, 255),
            "RIGHT TRIGGER": normalise(right_trigger, 0, 255)})
        return axes, pressed(bits, self.BUTTONS), dpad(bits, up=8, down=11, left=10, right=9)


def steam_controller(product):
    return SteamController2015() if product in MODEL_2015 else SteamController2026()
