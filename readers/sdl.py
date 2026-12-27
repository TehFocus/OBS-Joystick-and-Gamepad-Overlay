"""Reads controllers through SDL (the pygame-ce package). Used on a Mac."""
import os
import sys
import time

os.environ["SDL_JOYSTICK_ALLOW_BACKGROUND_EVENTS"] = "1"  # keep reading behind a game
os.environ["SDL_VIDEODRIVER"] = "dummy"                   # no window, no Dock icon
os.environ["SDL_JOYSTICK_MFI"] = "0"                      # that driver needs a real app window
os.environ["PYGAME_HIDE_SUPPORT_PROMPT"] = "1"

try:
    import pygame
except ImportError:
    sys.exit("The pygame-ce package is missing. Start the program with start.sh.")

from . import normalise


def usb_id(guid):
    """SDL stores the maker and product numbers inside its GUID, low byte first."""
    data = bytes.fromhex(guid)
    return f"{data[5]:02x}{data[4]:02x}:{data[9]:02x}{data[8]:02x}"


def run(state):
    pygame.display.init()
    pygame.joystick.init()
    joysticks = {}  # SDL instance id -> (our id, pygame joystick)
    while True:
        for event in pygame.event.get():
            if event.type == pygame.JOYDEVICEADDED:
                stick = pygame.joystick.Joystick(event.device_index)
                if stick.get_instance_id() in joysticks:
                    continue
                axes = [f"AXIS{i + 1}" for i in range(stick.get_numaxes())]
                device_id = state.connect(usb_id(stick.get_guid()), stick.get_name(), axes,
                                          stick.get_numbuttons(),
                                          range(1, stick.get_numhats() + 1))
                joysticks[stick.get_instance_id()] = device_id, stick
            elif event.type == pygame.JOYDEVICEREMOVED and event.instance_id in joysticks:
                state.disconnect(joysticks.pop(event.instance_id)[0])
        for device_id, stick in joysticks.values():
            state.update(
                device_id,
                {f"AXIS{i + 1}": normalise(stick.get_axis(i), -1, 1)
                 for i in range(stick.get_numaxes())},
                {i + 1 for i in range(stick.get_numbuttons()) if stick.get_button(i)},
                {i + 1: list(stick.get_hat(i)) for i in range(stick.get_numhats())})
        time.sleep(max(state.interval, 1 / 125))
